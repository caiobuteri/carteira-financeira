import type { Notification } from '../domain/notification.js';

/** Posição na listagem (mais recentes primeiro): created_at com o id como desempate. */
export interface NotificationPosition {
  readonly createdAt: Date;
  readonly id: string;
}

export interface NotificationListOptions {
  readonly after?: NotificationPosition;
  readonly limit: number;
  readonly unreadOnly: boolean;
}

export type MarkReadOutcome = 'marked' | 'already-read' | 'not-found';

export abstract class NotificationRepository {
  abstract addMany(notifications: readonly Notification[]): Promise<void>;
  abstract list(userId: string, options: NotificationListOptions): Promise<Notification[]>;
  abstract countUnread(userId: string): Promise<number>;
  abstract markRead(userId: string, notificationId: string, at: Date): Promise<MarkReadOutcome>;
  abstract markAllRead(userId: string, at: Date): Promise<number>;
}
