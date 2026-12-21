import { Injectable, Logger } from '@nestjs/common';
import { Gauge } from 'prom-client';
import { Metrics } from '../../../observability/metrics/metrics.js';
import { PrismaService } from '../database/prisma.service.js';

interface Backlog {
  readonly pending: number;
  readonly oldestAgeSeconds: number;
}

/** As duas séries vêm da mesma consulta; o cache evita consultar duas vezes por scrape. */
const CACHE_MS = 1_000;

/**
 * Backlog do outbox, calculado no momento do scrape. É o sinal principal da saúde
 * da mensageria: se a idade do evento pendente mais antigo cresce, a publicação
 * parou (broker fora, worker travado) mesmo que nenhum erro esteja sendo logado.
 */
@Injectable()
export class OutboxMetrics {
  private readonly logger = new Logger(OutboxMetrics.name);
  private cache?: { readonly at: number; readonly value: Promise<Backlog> };

  constructor(
    metrics: Metrics,
    private readonly prisma: PrismaService,
  ) {
    const read = () => this.read();
    new Gauge({
      name: 'carteira_outbox_pending_events',
      help: 'Eventos gravados no outbox e ainda não publicados.',
      registers: [metrics.registry],
      async collect() {
        const backlog = await read();
        if (backlog) this.set(backlog.pending);
      },
    });
    new Gauge({
      name: 'carteira_outbox_oldest_pending_age_seconds',
      help: 'Idade do evento pendente mais antigo (atraso de publicação).',
      registers: [metrics.registry],
      async collect() {
        const backlog = await read();
        if (backlog) this.set(backlog.oldestAgeSeconds);
      },
    });
  }

  /** Falha na consulta não derruba o /metrics: as séries ficam com o último valor. */
  private async read(): Promise<Backlog | undefined> {
    const now = Date.now();
    if (!this.cache || now - this.cache.at > CACHE_MS) {
      this.cache = { at: now, value: this.query() };
    }
    try {
      return await this.cache.value;
    } catch (error) {
      this.logger.warn({ err: error }, 'Não foi possível medir o backlog do outbox');
      return undefined;
    }
  }

  private async query(): Promise<Backlog> {
    const [row] = await this.prisma.$queryRaw<{ pending: number; oldest: number }[]>`
      SELECT count(*)::int AS pending,
             COALESCE(EXTRACT(EPOCH FROM now() - min(occurred_at)), 0)::float8 AS oldest
      FROM outbox_events
      WHERE published_at IS NULL`;
    return { pending: row?.pending ?? 0, oldestAgeSeconds: row?.oldest ?? 0 };
  }
}
