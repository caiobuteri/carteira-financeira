import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { connect, type ChannelModel, type ConfirmChannel } from 'amqplib';
import { inject } from 'vitest';
import { ReverseTransferUseCase } from '../../src/modules/wallet/application/use-cases/reverse-transfer.use-case.js';
import { TransferUseCase } from '../../src/modules/wallet/application/use-cases/transfer.use-case.js';
import { WALLET_EVENTS } from '../../src/modules/wallet/contracts/wallet-events.js';
import { Metrics } from '../../src/observability/metrics/metrics.js';
import type { IntegrationEvent } from '../../src/shared/application/integration-event.js';
import { PrismaService } from '../../src/shared/infrastructure/database/prisma.service.js';
import {
  EVENTS_EXCHANGE,
  NOTIFICATIONS_DEAD_LETTER_QUEUE,
  assertTopology,
} from '../../src/shared/infrastructure/messaging/topology.js';
import { createUser } from '../support/factories.js';
import { createTestApp, createTestWorker } from '../support/test-app.js';

const ASYNC = { timeout: 15_000, interval: 100 };

/**
 * Fluxo assíncrono de ponta a ponta, com broker real: a API grava o evento no outbox
 * na mesma transação da operação; o worker publica (relay), o RabbitMQ roteia e o
 * consumidor grava a notificação com deduplicação (inbox).
 */
describe('Outbox → RabbitMQ → consumidor de notificações (broker real)', () => {
  let api: NestExpressApplication;
  let worker: INestApplicationContext;
  let prisma: PrismaService;
  let broker: ChannelModel;
  let channel: ConfirmChannel;

  beforeAll(async () => {
    const rabbitmqUrl = inject('rabbitmqUrl');
    if (!rabbitmqUrl) throw new Error('Esta suíte precisa do RabbitMQ do global setup');

    api = await createTestApp();
    worker = await createTestWorker();
    prisma = api.get(PrismaService);

    // Canal próprio do teste, para injetar mensagens como faria outro produtor.
    broker = await connect(rabbitmqUrl);
    channel = await broker.createConfirmChannel();
    await assertTopology(channel);
  });

  afterAll(async () => {
    await broker?.close();
    await worker?.close();
    await api?.close();
  });

  const notificationsOf = (userId: string) =>
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });

  const typesOf = async (userId: string) => (await notificationsOf(userId)).map((n) => n.type);

  async function consumed(outcome: string): Promise<number> {
    const metric = await worker.get(Metrics).eventsConsumed.get();
    return metric.values
      .filter((value) => value.labels.outcome === outcome)
      .reduce((sum, value) => sum + value.value, 0);
  }

  async function publishRaw(routingKey: string, content: string, messageId?: string): Promise<void> {
    channel.publish(EVENTS_EXCHANGE, routingKey, Buffer.from(content), {
      messageId,
      contentType: 'application/json',
      persistent: true,
    });
    await channel.waitForConfirms();
  }

  it('uma transferência vira notificação para quem enviou e para quem recebeu', async () => {
    const alice = await createUser(api, 'Alice Souza');
    const bob = await createUser(api, 'Bob Lima');

    const { transaction } = await api.get(TransferUseCase).execute({
      senderId: alice.id,
      recipientKey: bob.email,
      amountCents: 2_550,
      description: 'Pizza',
    });

    await expect.poll(() => typesOf(alice.id), ASYNC).toEqual(['SIGNUP_BONUS', 'TRANSFER_SENT']);
    await expect.poll(() => typesOf(bob.id), ASYNC).toEqual(['SIGNUP_BONUS', 'TRANSFER_RECEIVED']);

    const [, sent] = await notificationsOf(alice.id);
    const [, received] = await notificationsOf(bob.id);
    expect(sent?.message).toBe('Você enviou R$ 25,50 para Bob Lima.');
    expect(received?.message).toBe('Você recebeu R$ 25,50 de Alice Souza. Mensagem: "Pizza"');

    // O evento foi publicado (relay) e consumido exatamente uma vez (inbox).
    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { aggregateId: transaction.id, eventType: WALLET_EVENTS.TRANSFER_COMPLETED },
    });
    expect(event.publishedAt).not.toBeNull();
    expect(await prisma.processedEvent.count({ where: { eventId: event.id } })).toBe(1);
  });

  it('estorno: o remetente é avisado do crédito e o destinatário do débito', async () => {
    const alice = await createUser(api, 'Alice');
    const bob = await createUser(api, 'Bob');
    const { transaction } = await api.get(TransferUseCase).execute({
      senderId: alice.id,
      recipientKey: bob.email,
      amountCents: 1_000,
    });
    await api.get(ReverseTransferUseCase).execute({ requesterId: alice.id, transactionId: transaction.id });

    await expect
      .poll(() => typesOf(alice.id), ASYNC)
      .toEqual(['SIGNUP_BONUS', 'TRANSFER_SENT', 'REVERSAL_COMPLETED']);
    await expect
      .poll(() => typesOf(bob.id), ASYNC)
      .toEqual(['SIGNUP_BONUS', 'TRANSFER_RECEIVED', 'TRANSFER_REVERSED']);
  });

  it('o mesmo evento entregue de novo é descartado pelo inbox: o efeito acontece uma vez só', async () => {
    const alice = await createUser(api, 'Alice');
    const bob = await createUser(api, 'Bob');
    const { transaction } = await api.get(TransferUseCase).execute({
      senderId: alice.id,
      recipientKey: bob.email,
      amountCents: 700,
    });
    const row = await prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId: transaction.id } });
    await expect.poll(() => prisma.processedEvent.count({ where: { eventId: row.id } }), ASYNC).toBe(1);
    const before = await prisma.notification.count({ where: { userId: { in: [alice.id, bob.id] } } });
    const duplicatesBefore = await consumed('duplicate');

    // At-least-once: o relay pode republicar (queda entre o confirm e o UPDATE). Simulamos isso.
    const envelope: IntegrationEvent = {
      id: row.id,
      type: row.eventType,
      occurredAt: row.occurredAt.toISOString(),
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      payload: row.payload as Record<string, unknown>,
    };
    await publishRaw(row.eventType, JSON.stringify(envelope), row.id);

    await expect.poll(() => consumed('duplicate'), ASYNC).toBe(duplicatesBefore + 1);
    expect(await prisma.notification.count({ where: { userId: { in: [alice.id, bob.id] } } })).toBe(before);
  });

  it('mensagem malformada vai para a DLQ, sem reentregas infinitas e sem travar a fila', async () => {
    const { messageCount: dlqBefore } = await channel.checkQueue(NOTIFICATIONS_DEAD_LETTER_QUEUE);

    await publishRaw(WALLET_EVENTS.TRANSFER_COMPLETED, '{ "isto": "não é um envelope válido"');

    await expect
      .poll(async () => (await channel.checkQueue(NOTIFICATIONS_DEAD_LETTER_QUEUE)).messageCount, ASYNC)
      .toBe(dlqBefore + 1);

    // A fila principal continua andando: um cadastro novo é notificado normalmente.
    const carol = await createUser(api, 'Carol');
    await expect.poll(() => typesOf(carol.id), ASYNC).toEqual(['SIGNUP_BONUS']);
  });
});
