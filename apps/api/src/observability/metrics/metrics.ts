import { Injectable } from '@nestjs/common';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';
import { AppConfig } from '../../config/app-config.js';

/**
 * Registro Prometheus do processo e as métricas compartilhadas. Cada processo (API,
 * worker) tem o seu, exposto na porta de operação (METRICS_PORT), separada da porta
 * pública: /metrics nunca passa pelo proxy nem fica acessível a clientes.
 *
 * Cardinalidade sob controle: rótulos só com valores de conjunto fechado (rota como
 * template, código de erro, tipo de evento), nunca ids ou URLs cruas.
 */
@Injectable()
export class Metrics {
  readonly registry = new Registry();

  /** RED da API: o _count dá a taxa, o status dá os erros e os buckets dão a latência. */
  readonly httpRequestDuration = new Histogram({
    name: 'http_server_request_duration_seconds',
    help: 'Duração das requisições HTTP, por rota (template) e status.',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [this.registry],
  });

  /** Erros devolvidos ao cliente por código: regras de negócio, segurança e falhas internas. */
  readonly apiErrors = new Counter({
    name: 'carteira_api_errors_total',
    help: 'Respostas de erro (Problem Details) por código, ex.: insufficient-funds, refresh-token-reused.',
    labelNames: ['code', 'status'] as const,
    registers: [this.registry],
  });

  /** Cada evento publicado é uma operação de negócio confirmada (depósito, transferência, estorno...). */
  readonly outboxPublished = new Counter({
    name: 'carteira_outbox_published_total',
    help: 'Eventos do outbox publicados no broker, por tipo.',
    labelNames: ['event_type'] as const,
    registers: [this.registry],
  });

  readonly outboxPublishFailures = new Counter({
    name: 'carteira_outbox_publish_failures_total',
    help: 'Falhas ao publicar eventos do outbox (serão retentadas com backoff).',
    labelNames: ['event_type'] as const,
    registers: [this.registry],
  });

  readonly eventsConsumed = new Counter({
    name: 'carteira_events_consumed_total',
    help: 'Mensagens consumidas, por consumidor, tipo e resultado (processed, duplicate, retried, dead-lettered).',
    labelNames: ['consumer', 'event_type', 'outcome'] as const,
    registers: [this.registry],
  });

  readonly housekeepingDeleted = new Counter({
    name: 'carteira_housekeeping_deleted_total',
    help: 'Linhas removidas pela limpeza periódica, por tabela.',
    labelNames: ['table'] as const,
    registers: [this.registry],
  });

  constructor(config: AppConfig) {
    this.registry.setDefaultLabels({ service: config.serviceName });
    // CPU, memória, heap, GC, handles e atraso do event loop do Node.
    collectDefaultMetrics({ register: this.registry });
  }
}
