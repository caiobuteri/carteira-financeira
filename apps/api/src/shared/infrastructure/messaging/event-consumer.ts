import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import type { ChannelWrapper } from 'amqp-connection-manager';
import type { ConsumeMessage } from 'amqplib';
import { z } from 'zod';
import { MalformedEventError, type IntegrationEvent } from '../../application/integration-event.js';
import { Inbox, type InboxOutcome } from './inbox.js';
import { RabbitMqConnection } from './rabbitmq.connection.js';
import { assertTopology, MAX_DELIVERIES } from './topology.js';

const RETRY_BASE_MS = 500;
const RETRY_MAX_MS = 10_000;

const envelopeSchema = z.object({
  id: z.uuid(),
  type: z.string().min(1).max(128),
  occurredAt: z.iso.datetime(),
  aggregateType: z.string().min(1),
  aggregateId: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
});

export function decodeEnvelope(content: Buffer): IntegrationEvent {
  let raw: unknown;
  try {
    raw = JSON.parse(content.toString('utf8'));
  } catch {
    throw new MalformedEventError('corpo não é JSON');
  }
  const result = envelopeSchema.safeParse(raw);
  if (!result.success) throw new MalformedEventError(z.prettifyError(result.error));
  return result.data;
}

export interface EventConsumerOptions {
  /** Nome estável do consumidor: é a chave da deduplicação no inbox. */
  readonly name: string;
  readonly queue: string;
  readonly prefetch: number;
  readonly handle: (event: IntegrationEvent) => Promise<void>;
}

export interface ConsumerListener {
  onOutcome?(outcome: InboxOutcome | 'retried' | 'dead-lettered', eventType: string): void;
}

/**
 * Consumidor genérico do RabbitMQ. Para cada mensagem:
 * 1. decodifica e valida o envelope (malformado → DLQ direto, sem retry);
 * 2. continua o trace do produtor (traceparent nos headers);
 * 3. executa o handler através do inbox (efeito único mesmo com reentrega);
 * 4. ack no sucesso; em erro transitório, espera um backoff e devolve à fila. A quorum
 *    queue conta as entregas e, ao passar de x-delivery-limit, manda para a DLQ.
 */
export class EventConsumer {
  private readonly logger: Logger;
  private readonly tracer = trace.getTracer('carteira.messaging');
  private readonly inFlight = new Set<Promise<void>>();
  private readonly abort = new AbortController();
  private channel?: ChannelWrapper;

  constructor(
    private readonly connection: RabbitMqConnection,
    private readonly inbox: Inbox,
    private readonly options: EventConsumerOptions,
    private readonly listener: ConsumerListener = {},
  ) {
    this.logger = new Logger(`EventConsumer:${options.name}`);
  }

  /** Não espera o broker: se ele estiver fora, o consumo começa quando a conexão subir. */
  async start(): Promise<void> {
    const channel = this.connection.createChannel(`consumer:${this.options.name}`, assertTopology);
    this.channel = channel;
    await channel.consume(
      this.options.queue,
      (message) => {
        const work = this.onMessage(channel, message);
        this.inFlight.add(work);
        void work.finally(() => this.inFlight.delete(work));
      },
      { prefetch: this.options.prefetch },
    );
  }

  /** Para de receber, espera as mensagens em processamento e só então fecha o canal. */
  async stop(): Promise<void> {
    if (!this.channel) return;
    this.abort.abort();
    await this.channel.cancelAll();
    await Promise.allSettled(this.inFlight);
    await this.channel.close();
  }

  private async onMessage(channel: ChannelWrapper, message: ConsumeMessage): Promise<void> {
    let event: IntegrationEvent;
    try {
      event = decodeEnvelope(message.content);
    } catch (error) {
      this.deadLetter(channel, message, error, 'unknown');
      return;
    }

    const parent = propagation.extract(ROOT_CONTEXT, message.properties.headers ?? {});
    await this.tracer.startActiveSpan(
      `${this.options.queue} process`,
      {
        kind: SpanKind.CONSUMER,
        attributes: {
          'messaging.system': 'rabbitmq',
          'messaging.operation.type': 'process',
          'messaging.destination.name': this.options.queue,
          'messaging.message.id': event.id,
          'messaging.rabbitmq.destination.routing_key': event.type,
        },
      },
      parent,
      async (span) => {
        try {
          const outcome = await this.inbox.processOnce(this.options.name, event.id, () =>
            this.options.handle(event),
          );
          if (outcome === 'duplicate') {
            this.logger.debug({ eventId: event.id, eventType: event.type }, 'Evento duplicado ignorado');
          }
          this.listener.onOutcome?.(outcome, event.type);
          this.settle(() => channel.ack(message));
        } catch (error) {
          span.recordException(error as Error);
          span.setStatus({ code: SpanStatusCode.ERROR });
          if (error instanceof MalformedEventError) this.deadLetter(channel, message, error, event.type);
          else await this.retryLater(channel, message, event, error);
        } finally {
          span.end();
        }
      },
    );
  }

  private async retryLater(
    channel: ChannelWrapper,
    message: ConsumeMessage,
    event: IntegrationEvent,
    error: unknown,
  ): Promise<void> {
    const deliveries = Number(message.properties.headers?.['x-delivery-count'] ?? 0);
    const delayMs = Math.min(RETRY_BASE_MS * 2 ** deliveries, RETRY_MAX_MS);
    const exhausted = deliveries + 1 >= MAX_DELIVERIES;

    this.logger[exhausted ? 'error' : 'warn'](
      { err: error, eventId: event.id, eventType: event.type, deliveries, delayMs },
      exhausted
        ? 'Falha ao processar evento; limite de entregas atingido, o broker vai movê-lo para a DLQ'
        : 'Falha ao processar evento; devolvendo à fila para nova tentativa',
    );
    this.listener.onOutcome?.(exhausted ? 'dead-lettered' : 'retried', event.type);

    // Espera dentro do slot de prefetch (backoff simples sem fila de atraso). No shutdown, devolve já.
    try {
      await sleep(delayMs, undefined, { signal: this.abort.signal });
    } catch {
      // interrompido pelo stop()
    }
    this.settle(() => channel.nack(message, false, true));
  }

  private deadLetter(
    channel: ChannelWrapper,
    message: ConsumeMessage,
    error: unknown,
    eventType: string,
  ): void {
    this.logger.error(
      { err: error, messageId: message.properties.messageId },
      'Mensagem malformada enviada para a DLQ',
    );
    this.listener.onOutcome?.('dead-lettered', eventType);
    // requeue=false: com x-dead-letter-exchange configurado, a mensagem vai para a DLQ.
    this.settle(() => channel.nack(message, false, false));
  }

  /** Se o canal caiu depois da entrega, o ack falha; o broker reentrega a mensagem e o inbox absorve a duplicata. */
  private settle(action: () => void): void {
    try {
      action();
    } catch (error) {
      this.logger.warn({ err: error }, 'Não foi possível confirmar a mensagem (canal reconectado)');
    }
  }
}
