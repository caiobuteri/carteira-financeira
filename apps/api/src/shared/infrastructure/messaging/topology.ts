import type { ConfirmChannel } from 'amqplib';

export const EVENTS_EXCHANGE = 'carteira.events';
export const DEAD_LETTER_EXCHANGE = 'carteira.events.dlx';
export const NOTIFICATIONS_QUEUE = 'notifications.wallet-events';
export const NOTIFICATIONS_DEAD_LETTER_QUEUE = 'notifications.wallet-events.dlq';

/** Reentregas antes de a mensagem ser considerada "venenosa" e ir para a DLQ. */
export const MAX_DELIVERIES = 5;

/**
 * Declara a topologia completa (operação idempotente). Publicador e consumidor
 * declaram tudo: se o publicador subir antes do consumidor, a fila já existe e
 * nenhuma mensagem se perde por falta de rota.
 *
 * - Exchange topic: cada consumidor assina só os padrões de routing key que quer.
 * - Quorum queue: replicada (Raft) e com contagem de entregas, o que permite o
 *   x-delivery-limit; ao estourar o limite, a mensagem vai para a DLQ.
 * - Dead-lettering at-least-once: a mensagem só sai da fila de origem depois de
 *   confirmada na DLQ (exige x-overflow reject-publish).
 */
export async function assertTopology(channel: ConfirmChannel): Promise<void> {
  await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
  await channel.assertExchange(DEAD_LETTER_EXCHANGE, 'topic', { durable: true });

  await channel.assertQueue(NOTIFICATIONS_DEAD_LETTER_QUEUE, {
    durable: true,
    arguments: { 'x-queue-type': 'quorum' },
  });
  await channel.bindQueue(NOTIFICATIONS_DEAD_LETTER_QUEUE, DEAD_LETTER_EXCHANGE, '#');

  await channel.assertQueue(NOTIFICATIONS_QUEUE, {
    durable: true,
    arguments: {
      'x-queue-type': 'quorum',
      'x-delivery-limit': MAX_DELIVERIES,
      'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
      'x-dead-letter-strategy': 'at-least-once',
      'x-overflow': 'reject-publish',
    },
  });
  await channel.bindQueue(NOTIFICATIONS_QUEUE, EVENTS_EXCHANGE, 'wallet.#');
}
