import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { AppConfig } from '../config/app-config.js';
import { Prisma } from '../generated/prisma/client.js';
import { Metrics } from '../observability/metrics/metrics.js';
import { PrismaUnitOfWork } from '../shared/infrastructure/database/prisma-unit-of-work.js';
import { PeriodicTask } from '../shared/infrastructure/scheduling/periodic-task.js';

const RUN_EVERY_MS = 60 * 60_000;
const FIRST_RUN_AFTER_MS = 15_000;
const BATCH_SIZE = 1_000;
/** Chave do advisory lock do Postgres: com várias réplicas do worker, só uma limpa por vez. */
const ADVISORY_LOCK_KEY = 4_815_162_342;
/** Bem acima do pior caso de reentrega de um evento, que é de minutos. */
const OUTBOX_RETENTION_DAYS = 7;
const INBOX_RETENTION_DAYS = 7;

interface RetentionRule {
  readonly table: string;
  /** DELETE de no máximo `limit` linhas (lotes curtos não seguram locks por muito tempo). */
  readonly purge: (limit: number) => Prisma.Sql;
}

/**
 * Remove dados técnicos que já cumpriram o seu papel. Nada aqui é dado financeiro:
 * o ledger é imutável e nunca é apagado.
 */
@Injectable()
export class HousekeepingJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HousekeepingJob.name);
  private readonly task: PeriodicTask;
  private readonly rules: readonly RetentionRule[];

  constructor(
    private readonly uow: PrismaUnitOfWork,
    private readonly metrics: Metrics,
    config: AppConfig,
  ) {
    this.rules = [
      {
        // Depois do TTL, a chave pode ser reutilizada: o cliente já teve tempo de repetir a chamada.
        table: 'idempotency_keys',
        purge: (limit) => Prisma.sql`
          DELETE FROM idempotency_keys WHERE (user_id, key) IN (
            SELECT user_id, key FROM idempotency_keys
            WHERE created_at < now() - make_interval(hours => ${config.wallet.idempotencyKeyTtlHours})
            LIMIT ${limit})`,
      },
      {
        // Token expirado já é recusado; guardá-lo não ajuda mais na detecção de reuso.
        table: 'refresh_tokens',
        purge: (limit) => Prisma.sql`
          DELETE FROM refresh_tokens WHERE id IN (
            SELECT id FROM refresh_tokens WHERE expires_at < now() LIMIT ${limit})`,
      },
      {
        table: 'outbox_events',
        purge: (limit) => Prisma.sql`
          DELETE FROM outbox_events WHERE id IN (
            SELECT id FROM outbox_events
            WHERE published_at < now() - make_interval(days => ${OUTBOX_RETENTION_DAYS})
            LIMIT ${limit})`,
      },
      {
        table: 'processed_events',
        purge: (limit) => Prisma.sql`
          DELETE FROM processed_events WHERE (consumer, event_id) IN (
            SELECT consumer, event_id FROM processed_events
            WHERE processed_at < now() - make_interval(days => ${INBOX_RETENTION_DAYS})
            LIMIT ${limit})`,
      },
    ];
    this.task = new PeriodicTask({
      name: HousekeepingJob.name,
      intervalMs: RUN_EVERY_MS,
      initialDelayMs: FIRST_RUN_AFTER_MS,
      run: () => this.runOnce(),
    });
  }

  onApplicationBootstrap(): void {
    this.task.start();
  }

  async onModuleDestroy(): Promise<void> {
    await this.task.stop();
  }

  async runOnce(): Promise<void> {
    for (const rule of this.rules) {
      let total = 0;
      for (;;) {
        const deleted = await this.purgeBatch(rule);
        if (deleted === null) {
          this.logger.debug('Limpeza em andamento em outra réplica; pulando esta rodada');
          return;
        }
        total += deleted;
        if (deleted < BATCH_SIZE) break;
      }
      if (total > 0) {
        this.metrics.housekeepingDeleted.inc({ table: rule.table }, total);
        this.logger.log({ table: rule.table, deleted: total }, 'Dados expirados removidos');
      }
    }
  }

  /** null = outra réplica tem o lock. O lock é de transação: some sozinho no commit, sem risco de vazar. */
  private purgeBatch(rule: RetentionRule): Promise<number | null> {
    return this.uow.run(async () => {
      const tx = this.uow.transactionClient;
      const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(${ADVISORY_LOCK_KEY}) AS acquired`;
      if (!lock?.acquired) return null;
      return tx.$executeRaw(rule.purge(BATCH_SIZE));
    });
  }
}
