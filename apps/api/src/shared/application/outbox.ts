export interface OutboxMessage {
  /** Nome do evento; também é a routing key no RabbitMQ (ex.: wallet.transfer.completed). */
  readonly eventType: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  /** Precisa ser serializável em JSON (bigint não é: converta antes). */
  readonly payload: Readonly<Record<string, unknown>>;
}

/**
 * Transactional Outbox: o evento é gravado na mesma transação da mudança de estado,
 * e um processo separado (worker) o publica no broker depois. Ou os dois são
 * confirmados, ou nenhum: elimina o "dual write" (gravar no banco e publicar no
 * broker em passos independentes, em que um pode falhar sem o outro).
 */
export abstract class Outbox {
  abstract add(message: OutboxMessage): Promise<void>;
}
