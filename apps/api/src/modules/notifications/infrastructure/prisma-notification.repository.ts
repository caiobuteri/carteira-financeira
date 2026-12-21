import { Injectable } from '@nestjs/common';
import { PrismaUnitOfWork } from '../../../shared/infrastructure/database/prisma-unit-of-work.js';
import type { Notification } from '../domain/notification.js';
import {
  NotificationRepository,
  type MarkReadOutcome,
  type NotificationListOptions,
} from '../application/ports.js';

const COLUMNS = {
  id: true,
  userId: true,
  type: true,
  title: true,
  message: true,
  readAt: true,
  createdAt: true,
} as const;

@Injectable()
export class PrismaNotificationRepository extends NotificationRepository {
  constructor(private readonly uow: PrismaUnitOfWork) {
    super();
  }

  async addMany(notifications: readonly Notification[]): Promise<void> {
    await this.uow.client.notification.createMany({ data: [...notifications] });
  }

  list(userId: string, { after, limit, unreadOnly }: NotificationListOptions): Promise<Notification[]> {
    // Keyset explícito em (created_at, id), em vez do `cursor` do Prisma: aquele assume
    // que a linha do cursor ainda satisfaz o filtro, o que falha em "só não lidas"
    // quando ela foi marcada como lida entre uma página e outra.
    return this.uow.client.notification.findMany({
      select: COLUMNS,
      where: {
        userId,
        ...(unreadOnly ? { readAt: null } : {}),
        ...(after
          ? {
              OR: [
                { createdAt: { lt: after.createdAt } },
                { createdAt: after.createdAt, id: { lt: after.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
  }

  countUnread(userId: string): Promise<number> {
    return this.uow.client.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, notificationId: string, at: Date): Promise<MarkReadOutcome> {
    // O filtro por userId faz a autorização: notificação de outro usuário é "não encontrada".
    const { count } = await this.uow.client.notification.updateMany({
      where: { id: notificationId, userId, readAt: null },
      data: { readAt: at },
    });
    if (count > 0) return 'marked';

    const exists = await this.uow.client.notification.count({ where: { id: notificationId, userId } });
    return exists > 0 ? 'already-read' : 'not-found';
  }

  async markAllRead(userId: string, at: Date): Promise<number> {
    const { count } = await this.uow.client.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: at },
    });
    return count;
  }
}
