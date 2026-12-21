import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { AppConfig } from '../../../config/app-config.js';
import { Metrics } from '../../../observability/metrics/metrics.js';
import type { IntegrationEvent } from '../../application/integration-event.js';
import { PrismaService } from '../database/prisma.service.js';
import { EventPublisher } from '../messaging/event-publisher.js';
import { EVENTS_EXCHANGE } from '../messaging/topology.js';
import { PeriodicTask } from '../scheduling/periodic-task.js';

/** Tempo de posse de um lote reivindicado. Se o worker morrer no meio, outro reassume depois disso. */
const LEASE_SECONDS = 30;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_MAX_MS = 5 * 60_000;
const MAX_ERROR_LENGTH = 1_000;

interface ClaimedRow {
  id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  trace_context: Record<string, string> | null;
  occurred_at: Date;
  attempts: number;
}

export interface RelayBatchResult {
  readonly claimed: number;
  readonly published: number;
  readonly failed: number;
}

/**
 * Relay do transactional outbox: lê eventos pendentes e os publica no RabbitMQ.
 *
 * - Reivindicação com lease: um UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)
 *   marca o lote como "em publicação" por LEASE_SECONDS. Várias réplicas do worker
 *   dividem o trabalho sem publicar o mesmo evento em paralelo, e nenhuma transação
 *   fica aberta durante a ida ao broker.
 * - Só marca como publicado depois do publisher confirm. Se cair entre o confirm e o
 *   UPDATE, o evento é publicado de novo: a entrega é at-least-once, e por isso os
 *   consumidores deduplicam pelo id do evento (inbox).
 * - Falha de publicação (broker fora, timeout) reagenda com backoff exponencial,
 *   sem limite de tentativas: o problema é de infraestrutura, não do evento.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelay.name);
  private readonly tracer = trace.getTracer('carteira.outbox');
  private readonly task: PeriodicTask;

  constructor(
    private readonly prisma: PrismaService,
    private readonly publisher: EventPublisher,
    private readonly metrics: Metrics,
    private readonly config: AppConfig,
  ) {
    this.task = new PeriodicTask({
      name: OutboxRelay.name,
      intervalMs: config.messaging.outboxPollIntervalMs,
      // Lote cheio: provavelmente há mais pendentes, então drena sem esperar o intervalo.
      run: async () => (await this.relayBatch()).claimed === config.messaging.outboxBatchSize,
    });
  }

  onApplicationBootstrap(): void {
    this.task.start();
  }

  /** onModuleDestroy (e não onApplicationShutdown): para de trabalhar antes de as conexões fecharem. */
  async onModuleDestroy(): Promise<void> {
    await this.task.stop();
  }

  async relayBatch(): Promise<RelayBatchResult> {
    const batch = await this.claimBatch();
    if (batch.length === 0) return { claimed: 0, published: 0, failed: 0 };

    const results = await Promise.allSettled(batch.map((row) => this.publish(row)));

    const publishedIds: string[] = [];
    const failures: { row: ClaimedRow; error: unknown }[] = [];
    results.forEach((result, index) => {
      const row = batch[index] as ClaimedRow;
      if (result.status === 'fulfilled') publishedIds.push(row.id);
      else failures.push({ row, error: result.reason });
    });

    if (publishedIds.length > 0) {
      await this.prisma.$executeRaw`
        UPDATE outbox_events
        SET published_at = now(), last_error = NULL
        WHERE id = ANY(${publishedIds}::uuid[])`;
    }
    for (const { row, error } of failures) await this.reschedule(row, error);

    for (const row of batch) {
      const failed = failures.some((failure) => failure.row === row);
      (failed ? this.metrics.outboxPublishFailures : this.metrics.outboxPublished).inc({
        event_type: row.event_type,
      });
    }
    return { claimed: batch.length, published: publishedIds.length, failed: failures.length };
  }

  private async claimBatch(): Promise<ClaimedRow[]> {
    const rows = await this.prisma.$queryRaw<ClaimedRow[]>`
      UPDATE outbox_events
      SET attempts = attempts + 1,
          next_attempt_at = now() + make_interval(secs => ${LEASE_SECONDS})
      WHERE id IN (
        SELECT id FROM outbox_events
        WHERE published_at IS NULL AND next_attempt_at <= now()
        ORDER BY next_attempt_at
        LIMIT ${this.config.messaging.outboxBatchSize}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, aggregate_type, aggregate_id, event_type, payload, trace_context, occurred_at, attempts`;
    // RETURNING não garante ordem: publica na ordem em que os fatos aconteceram (melhor esforço).
    return rows.sort((a, b) => a.occurred_at.getTime() - b.occurred_at.getTime());
  }

  private async publish(row: ClaimedRow): Promise<void> {
    const event: IntegrationEvent = {
      id: row.id,
      type: row.event_type,
      occurredAt: row.occurred_at.toISOString(),
      aggregateType: row.aggregate_type,
      aggregateId: row.aggregate_id,
      payload: row.payload,
    };

    // Continua o trace da requisição que gerou o evento (contexto guardado no outbox).
    const origin = propagation.extract(ROOT_CONTEXT, row.trace_context ?? {});
    await this.tracer.startActiveSpan(
      `${EVENTS_EXCHANGE} publish`,
      {
        kind: SpanKind.PRODUCER,
        attributes: {
          'messaging.system': 'rabbitmq',
          'messaging.operation.type': 'send',
          'messaging.destination.name': EVENTS_EXCHANGE,
          'messaging.rabbitmq.destination.routing_key': event.type,
          'messaging.message.id': event.id,
        },
      },
      origin,
      async (span) => {
        try {
          const headers: Record<string, string> = {};
          propagation.inject(context.active(), headers);
          await this.publisher.publish(event, headers);
        } catch (error) {
          span.recordException(error as Error);
          span.setStatus({ code: SpanStatusCode.ERROR });
          throw error;
        } finally {
          span.end();
        }
      },
    );
  }

  private async reschedule(row: ClaimedRow, error: unknown): Promise<void> {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
    const exponential = BACKOFF_BASE_MS * 2 ** Math.min(row.attempts - 1, 20);
    // Jitter evita que todos os eventos represados voltem ao mesmo tempo quando o broker volta.
    const delayMs = Math.min(exponential, BACKOFF_MAX_MS) + Math.floor(Math.random() * BACKOFF_BASE_MS);

    this.logger.warn(
      { eventId: row.id, eventType: row.event_type, attempts: row.attempts, delayMs, reason: message },
      'Falha ao publicar evento do outbox; nova tentativa agendada',
    );
    await this.prisma.$executeRaw`
      UPDATE outbox_events
      SET next_attempt_at = now() + make_interval(secs => ${delayMs / 1000}),
          last_error = ${message}
      WHERE id = ${row.id}::uuid`;
  }
}
