import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Metrics } from '../../src/observability/metrics/metrics.js';
import type { IntegrationEvent } from '../../src/shared/application/integration-event.js';
import { PrismaService } from '../../src/shared/infrastructure/database/prisma.service.js';
import { EventPublisher } from '../../src/shared/infrastructure/messaging/event-publisher.js';
import { OutboxRelay } from '../../src/shared/infrastructure/outbox/outbox-relay.js';
import { containerConfig, createTestApp } from '../support/test-app.js';

/** Publisher de teste: registra cada chamada e deixa o teste decidir o resultado. */
class RecordingPublisher extends EventPublisher {
  readonly calls: IntegrationEvent[] = [];

  constructor(
    private readonly outcome: (event: IntegrationEvent) => Promise<void> = () => Promise.resolve(),
  ) {
    super();
  }

  publish(event: IntegrationEvent): Promise<void> {
    this.calls.push(event);
    return this.outcome(event);
  }

  get ids(): string[] {
    return this.calls.map((event) => event.id);
  }
}

describe('Relay do outbox (PostgreSQL real)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    // Nada referencia o outbox: cada teste começa com a tabela vazia.
    await prisma.$executeRaw`TRUNCATE outbox_events`;
  });

  function relayWith(publisher: EventPublisher, batchSize = 50): OutboxRelay {
    const config = containerConfig({ OUTBOX_BATCH_SIZE: String(batchSize) });
    return new OutboxRelay(prisma, publisher, new Metrics(config), config);
  }

  /** Eventos pendentes, com occurred_at crescente; a inserção é embaralhada de propósito. */
  async function createPendingEvents(count: number): Promise<string[]> {
    const base = Date.now() - 60_000;
    const rows = Array.from({ length: count }, (_, index) => ({
      id: randomUUID(),
      aggregateType: 'test',
      aggregateId: randomUUID(),
      eventType: 'wallet.test_event',
      payload: { sequence: index },
      occurredAt: new Date(base + index * 10),
    }));
    await prisma.outboxEvent.createMany({ data: [...rows].reverse() });
    return rows.map((row) => row.id);
  }

  it('publica os pendentes na ordem em que aconteceram e marca como publicados', async () => {
    const ids = await createPendingEvents(5);
    const publisher = new RecordingPublisher();

    expect(await relayWith(publisher).relayBatch()).toEqual({ claimed: 5, published: 5, failed: 0 });

    expect(publisher.ids).toEqual(ids);
    expect(publisher.calls[0]).toMatchObject({
      type: 'wallet.test_event',
      aggregateType: 'test',
      payload: { sequence: 0 },
    });
    expect(await prisma.outboxEvent.count({ where: { publishedAt: null } })).toBe(0);

    // Já publicado não volta a ser publicado.
    expect(await relayWith(publisher).relayBatch()).toEqual({ claimed: 0, published: 0, failed: 0 });
  });

  it('broker fora do ar: o evento não se perde, é reagendado com backoff e guarda o motivo', async () => {
    const [id] = await createPendingEvents(1);
    const broken = new RecordingPublisher(() => Promise.reject(new Error('broker fora do ar')));

    expect(await relayWith(broken).relayBatch()).toEqual({ claimed: 1, published: 0, failed: 1 });

    const failed = await prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
    expect(failed.publishedAt).toBeNull();
    expect(failed.attempts).toBe(1);
    expect(failed.lastError).toBe('broker fora do ar');
    // Primeira falha: 1s de espera (mais até 1s de jitter).
    expect(failed.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 500);

    // Antes do horário agendado, ninguém tenta de novo.
    const healthy = new RecordingPublisher();
    expect(await relayWith(healthy).relayBatch()).toEqual({ claimed: 0, published: 0, failed: 0 });

    // Passado o backoff (simulado), o broker voltou: publica e limpa o erro.
    await prisma.$executeRaw`UPDATE outbox_events SET next_attempt_at = now() WHERE id = ${id}::uuid`;
    expect(await relayWith(healthy).relayBatch()).toEqual({ claimed: 1, published: 1, failed: 0 });

    const published = await prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
    expect(published.publishedAt).not.toBeNull();
    expect(published.attempts).toBe(2);
    expect(published.lastError).toBeNull();
  });

  it('enquanto um relay publica, o lote fica reservado (lease) e outro relay não o pega', async () => {
    await createPendingEvents(3);
    let releaseBroker!: () => void;
    const brokerAck = new Promise<void>((resolve) => {
      releaseBroker = resolve;
    });
    const slow = new RecordingPublisher(() => brokerAck);
    const other = new RecordingPublisher();

    const slowRun = relayWith(slow).relayBatch();
    await expect.poll(() => slow.calls.length).toBe(3);

    // Nenhuma transação fica aberta durante a publicação: a reserva é o lease gravado na linha.
    expect(await relayWith(other).relayBatch()).toEqual({ claimed: 0, published: 0, failed: 0 });

    releaseBroker();
    expect(await slowRun).toEqual({ claimed: 3, published: 3, failed: 0 });
    expect(other.calls).toEqual([]);
  });

  it('lease vencido (o worker morreu no meio da publicação): outro relay reassume o evento', async () => {
    const [id] = await createPendingEvents(1);
    // Estado deixado por um worker que reivindicou o evento e morreu antes de confirmar.
    await prisma.$executeRaw`
      UPDATE outbox_events SET attempts = 1, next_attempt_at = now() - interval '1 second'
      WHERE id = ${id}::uuid`;

    const publisher = new RecordingPublisher();
    expect(await relayWith(publisher).relayBatch()).toEqual({ claimed: 1, published: 1, failed: 0 });
    expect(publisher.ids).toEqual([id]);
  });

  it('relays concorrentes dividem o trabalho sem publicar nenhum evento duas vezes (SKIP LOCKED)', async () => {
    const ids = await createPendingEvents(60);
    const publishers = Array.from(
      { length: 3 },
      () => new RecordingPublisher(() => new Promise((resolve) => setTimeout(resolve, 2))),
    );

    // Três réplicas do worker drenando o outbox ao mesmo tempo, em lotes de 10.
    await Promise.all(
      publishers.map(async (publisher) => {
        const relay = relayWith(publisher, 10);
        while ((await relay.relayBatch()).claimed > 0);
      }),
    );

    const published = publishers.flatMap((publisher) => publisher.ids);
    expect(published).toHaveLength(60);
    expect(new Set(published)).toEqual(new Set(ids));
    expect(await prisma.outboxEvent.count({ where: { publishedAt: null } })).toBe(0);
  });
});
