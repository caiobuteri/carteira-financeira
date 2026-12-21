import { Module } from '@nestjs/common';
import { Inbox } from '../../shared/infrastructure/messaging/inbox.js';
import { NotificationRepository } from './application/ports.js';
import {
  ListNotificationsUseCase,
  MarkNotificationReadUseCase,
  RecordNotificationsUseCase,
} from './application/use-cases.js';
import { NotificationsController } from './http/notifications.controller.js';
import { PrismaNotificationRepository } from './infrastructure/prisma-notification.repository.js';
import { WalletEventsConsumer } from './infrastructure/wallet-events.consumer.js';

const repository = { provide: NotificationRepository, useClass: PrismaNotificationRepository };

/**
 * Notificações têm duas portas de entrada, em processos diferentes:
 * - HTTP (API): listar e marcar como lidas;
 * - fila (worker): consumir eventos da carteira e gravar as notificações.
 * O módulo depende da carteira só pelo contrato publicado dos eventos.
 */
@Module({
  controllers: [NotificationsController],
  providers: [repository, ListNotificationsUseCase, MarkNotificationReadUseCase],
})
export class NotificationsHttpModule {}

@Module({
  providers: [repository, Inbox, RecordNotificationsUseCase, WalletEventsConsumer],
})
export class NotificationsWorkerModule {}
