import { z } from 'zod';
import type { NotificationPage } from '../application/use-cases.js';
import { NOTIFICATION_TYPES, type Notification } from '../domain/notification.js';

export const notificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(128).optional(),
  unread: z.stringbool().default(false).meta({ description: 'true: só as não lidas.' }),
});

export type NotificationsQuery = z.infer<typeof notificationsQuerySchema>;

export const notificationParamsSchema = z.object({
  id: z.uuid({ error: 'Id de notificação inválido' }),
});

export type NotificationParams = z.infer<typeof notificationParamsSchema>;

const notificationSchema = z
  .object({
    id: z.uuid(),
    type: z.string().meta({
      description: `Um de: ${NOTIFICATION_TYPES.join(', ')}.`,
      example: 'TRANSFER_RECEIVED',
    }),
    title: z.string().meta({ example: 'Transferência recebida' }),
    message: z.string().meta({ example: 'Você recebeu R$ 25,50 de Alice Souza.' }),
    read: z.boolean(),
    readAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Notification' });

export const notificationPageSchema = z
  .object({
    items: z.array(notificationSchema),
    unreadCount: z.int().meta({ description: 'Total de não lidas (para o badge).' }),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'NotificationPage' });

export type NotificationPageResponse = z.infer<typeof notificationPageSchema>;

function presentNotification(notification: Notification): z.infer<typeof notificationSchema> {
  return {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    message: notification.message,
    read: notification.readAt !== null,
    readAt: notification.readAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString(),
  };
}

export function presentNotificationPage(page: NotificationPage): NotificationPageResponse {
  return {
    items: page.items.map(presentNotification),
    unreadCount: page.unreadCount,
    nextCursor: page.nextCursor,
  };
}
