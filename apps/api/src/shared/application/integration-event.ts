/**
 * Evento como trafega no broker (envelope). O `id` é o do registro no outbox:
 * estável entre reentregas, é a chave de deduplicação dos consumidores.
 */
export interface IntegrationEvent {
  readonly id: string;
  readonly type: string;
  readonly occurredAt: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

/** Evento que nunca será processável (formato inválido): vai direto para a DLQ, sem novas tentativas. */
export class MalformedEventError extends Error {
  constructor(reason: string) {
    super(`Evento malformado: ${reason}`);
    this.name = 'MalformedEventError';
  }
}
