import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Metrics } from '../../src/observability/metrics/metrics.js';
import { PrismaUnitOfWork } from '../../src/shared/infrastructure/database/prisma-unit-of-work.js';
import { PrismaService } from '../../src/shared/infrastructure/database/prisma.service.js';
import { HousekeepingJob } from '../../src/worker/housekeeping.job.js';
import { createUser, type TestUser } from '../support/factories.js';
import { containerConfig, createTestApp } from '../support/test-app.js';

const hash = () => randomBytes(32).toString('hex');
const ADVISORY_LOCK_KEY = 4_815_162_342;

describe('Limpeza periódica de dados técnicos (housekeeping)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let job: HousekeepingJob;
  let user: TestUser;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const config = containerConfig({ IDEMPOTENCY_KEY_TTL_HOURS: '24' });
    job = new HousekeepingJob(app.get(PrismaUnitOfWork), new Metrics(config), config);
    user = await createUser(app);
  });

  afterAll(async () => {
    await app?.close();
  });

  /** Um registro vencido e um recente de cada tipo; devolve os ids para conferência. */
  async function seed() {
    const keys = { expired: `expired-${randomUUID()}`, fresh: `fresh-${randomUUID()}` };
    await prisma.$executeRaw`
      INSERT INTO idempotency_keys (user_id, key, request_hash, created_at) VALUES
        (${user.id}::uuid, ${keys.expired}, ${hash()}, now() - interval '25 hours'),
        (${user.id}::uuid, ${keys.fresh}, ${hash()}, now() - interval '1 hour')`;

    const tokens = { expired: randomUUID(), valid: randomUUID() };
    await prisma.refreshToken.createMany({
      data: [
        {
          id: tokens.expired,
          userId: user.id,
          familyId: randomUUID(),
          tokenHash: hash(),
          expiresAt: new Date(Date.now() - 60_000),
        },
        {
          id: tokens.valid,
          userId: user.id,
          familyId: randomUUID(),
          tokenHash: hash(),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      ],
    });

    const events = { oldPublished: randomUUID(), recentPublished: randomUUID(), oldPending: randomUUID() };
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
    const event = (id: string) => ({
      id,
      aggregateType: 'test',
      aggregateId: randomUUID(),
      eventType: 'wallet.test_event',
      payload: {},
      occurredAt: daysAgo(30),
    });
    await prisma.outboxEvent.createMany({
      data: [
        { ...event(events.oldPublished), publishedAt: daysAgo(8) },
        { ...event(events.recentPublished), publishedAt: daysAgo(1) },
        // Pendente nunca é apagado, por mais antigo que seja: ainda precisa ser entregue.
        { ...event(events.oldPending), publishedAt: null },
      ],
    });

    const inbox = { old: randomUUID(), recent: randomUUID() };
    await prisma.processedEvent.createMany({
      data: [
        { consumer: 'test', eventId: inbox.old, processedAt: daysAgo(8) },
        { consumer: 'test', eventId: inbox.recent, processedAt: daysAgo(1) },
      ],
    });

    return { keys, tokens, events, inbox };
  }

  it('apaga só o que venceu e preserva o que ainda é útil', async () => {
    const { keys, tokens, events, inbox } = await seed();

    await job.runOnce();

    const remainingKeys = await prisma.idempotencyKey.findMany({
      where: { userId: user.id, key: { in: [keys.expired, keys.fresh] } },
    });
    expect(remainingKeys.map((key) => key.key)).toEqual([keys.fresh]);

    const remainingTokens = await prisma.refreshToken.findMany({
      where: { id: { in: [tokens.expired, tokens.valid] } },
    });
    expect(remainingTokens.map((token) => token.id)).toEqual([tokens.valid]);

    const remainingEvents = await prisma.outboxEvent.findMany({
      where: { id: { in: Object.values(events) } },
    });
    expect(remainingEvents.map((event) => event.id).sort()).toEqual(
      [events.recentPublished, events.oldPending].sort(),
    );

    const remainingInbox = await prisma.processedEvent.findMany({
      where: { eventId: { in: [inbox.old, inbox.recent] } },
    });
    expect(remainingInbox.map((row) => row.eventId)).toEqual([inbox.recent]);
  });

  it('se outra réplica já está limpando (advisory lock ocupado), a rodada é pulada sem esperar', async () => {
    const { keys } = await seed();

    await prisma.$transaction(async (tx) => {
      // Esta transação faz o papel da outra réplica, segurando o lock até o fim.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_KEY})`;
      await job.runOnce();
    });

    expect(await prisma.idempotencyKey.count({ where: { userId: user.id, key: keys.expired } })).toBe(1);

    // Lock liberado: a próxima rodada limpa normalmente.
    await job.runOnce();
    expect(await prisma.idempotencyKey.count({ where: { userId: user.id, key: keys.expired } })).toBe(0);
  });
});
