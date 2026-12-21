import { Injectable } from '@nestjs/common';
import { Clock } from '../../../shared/application/clock.js';
import type { IntegrationEvent } from '../../../shared/application/integration-event.js';
import { newId } from '../../../shared/domain/id.js';
import { NotificationNotFoundError, type Notification } from '../domain/notification.js';
import { decodeNotificationCursor, encodeNotificationCursor } from './notification-cursor.js';
import { NotificationRepository } from './ports.js';
import { notificationsFor } from './wallet-event-notifications.js';

/** Lado consumidor (worker): transforma um evento da carteira em notificações persistidas. */
@Injectable()
export class RecordNotificationsUseCase {
  constructor(private readonly notifications: NotificationRepository) {}

  /** Roda dentro da transação do inbox: notificação e marca de "processado" são gravadas juntas. */
  async execute(event: IntegrationEvent): Promise<number> {
    const drafts = notificationsFor(event);
    if (drafts.length === 0) return 0;

    // Data do fato, não do processamento: eventos são consumidos em paralelo (e com
    // retries), então a hora de processamento embaralharia a ordem do feed.
    const createdAt = new Date(event.occurredAt);
    await this.notifications.addMany(
      drafts.map((draft) => ({ ...draft, id: newId(), readAt: null, createdAt })),
    );
    return drafts.length;
  }
}

export interface NotificationPage {
  readonly items: readonly Notification[];
  readonly unreadCount: number;
  readonly nextCursor: string | null;
}

@Injectable()
export class ListNotificationsUseCase {
  constructor(private readonly notifications: NotificationRepository) {}

  async execute(input: {
    userId: string;
    limit: number;
    cursor?: string | undefined;
    unreadOnly: boolean;
  }): Promise<NotificationPage> {
    const after = input.cursor ? decodeNotificationCursor(input.cursor) : undefined;
    const [rows, unreadCount] = await Promise.all([
      // Um item a mais revela se existe próxima página, sem COUNT.
      this.notifications.list(input.userId, {
        limit: input.limit + 1,
        unreadOnly: input.unreadOnly,
        ...(after ? { after } : {}),
      }),
      this.notifications.countUnread(input.userId),
    ]);

    const items = rows.slice(0, input.limit);
    const last = items.at(-1);
    return {
      items,
      unreadCount,
      nextCursor: rows.length > input.limit && last ? encodeNotificationCursor(last) : null,
    };
  }
}

@Injectable()
export class MarkNotificationReadUseCase {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly clock: Clock,
  ) {}

  /** Idempotente: marcar de novo uma notificação já lida não é erro. De outro usuário, "não existe". */
  async execute(input: { userId: string; notificationId: string }): Promise<void> {
    const outcome = await this.notifications.markRead(input.userId, input.notificationId, this.clock.now());
    if (outcome === 'not-found') throw new NotificationNotFoundError();
  }

  async all(userId: string): Promise<number> {
    return this.notifications.markAllRead(userId, this.clock.now());
  }
}
