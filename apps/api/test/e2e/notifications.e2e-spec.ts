import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../../src/shared/infrastructure/database/prisma.service.js';
import { ApiClient, type Session } from '../support/api-client.js';
import { createTestApp } from '../support/test-app.js';

interface NotificationItem {
  id: string;
  title: string;
  read: boolean;
}

describe('Notificações (E2E)', () => {
  let app: NestExpressApplication;
  let api: ApiClient;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    api = await ApiClient.listen(app);
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  /**
   * Quem cria notificações é o worker, a partir dos eventos (coberto nos testes de
   * integração com o RabbitMQ). Aqui o foco é a API de leitura, então elas são semeadas.
   */
  async function seed(session: Session, count: number): Promise<string[]> {
    const base = Date.now() - 60_000;
    const rows = Array.from({ length: count }, (_, index) => ({
      id: randomUUID(),
      userId: session.id,
      type: 'TRANSFER_RECEIVED',
      title: `Notificação ${index + 1}`,
      message: 'Você recebeu R$ 1,00 de alguém.',
      createdAt: new Date(base + index * 1_000),
    }));
    await prisma.notification.createMany({ data: rows });
    return rows.map((row) => row.id);
  }

  const list = (session: Session, query = '') =>
    api.get(session, `/api/v1/notifications${query}`).expect(200);
  const titles = (items: NotificationItem[]) => items.map((item) => item.title);

  it('lista só as do usuário, mais recentes primeiro, paginadas, com o total de não lidas', async () => {
    const maria = await api.newSession();
    const joao = await api.newSession();
    await seed(maria, 5);
    await seed(joao, 2);

    const first = await list(maria, '?limit=3');
    expect(titles(first.body.items)).toEqual(['Notificação 5', 'Notificação 4', 'Notificação 3']);
    expect(first.body.unreadCount).toBe(5);

    const second = await list(maria, `?limit=3&cursor=${first.body.nextCursor as string}`);
    expect(titles(second.body.items)).toEqual(['Notificação 2', 'Notificação 1']);
    expect(second.body.nextCursor).toBeNull();
  });

  it('marcar como lida: 204 e idempotente; a notificação de outra pessoa "não existe" (404)', async () => {
    const maria = await api.newSession();
    const joao = await api.newSession();
    const [first] = await seed(maria, 2);

    await api.post(maria, `/api/v1/notifications/${first as string}/read`).expect(204);
    await api.post(maria, `/api/v1/notifications/${first as string}/read`).expect(204);
    const fromOther = await api.post(joao, `/api/v1/notifications/${first as string}/read`).expect(404);
    expect(fromOther.body.code).toBe('notification-not-found');

    const unread = await list(maria, '?unread=true');
    expect(titles(unread.body.items)).toEqual(['Notificação 2']);
    expect(unread.body.unreadCount).toBe(1);
  });

  it('marcar todas como lidas zera o contador', async () => {
    const maria = await api.newSession();
    await seed(maria, 3);

    await api.post(maria, '/api/v1/notifications/read-all').expect(204);

    const page = await list(maria);
    expect(page.body.unreadCount).toBe(0);
    expect((page.body.items as NotificationItem[]).every((item) => item.read)).toBe(true);
  });
});
