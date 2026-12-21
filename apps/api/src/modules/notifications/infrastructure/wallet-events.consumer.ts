import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { Metrics } from '../../../observability/metrics/metrics.js';
import { EventConsumer } from '../../../shared/infrastructure/messaging/event-consumer.js';
import { Inbox } from '../../../shared/infrastructure/messaging/inbox.js';
import { RabbitMqConnection } from '../../../shared/infrastructure/messaging/rabbitmq.connection.js';
import { NOTIFICATIONS_QUEUE } from '../../../shared/infrastructure/messaging/topology.js';
import { RecordNotificationsUseCase } from '../application/use-cases.js';

/** Liga a fila de eventos da carteira ao caso de uso que grava as notificações. */
@Injectable()
export class WalletEventsConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly consumer: EventConsumer;

  constructor(
    connection: RabbitMqConnection,
    inbox: Inbox,
    recordNotifications: RecordNotificationsUseCase,
    metrics: Metrics,
  ) {
    const name = 'notifications';
    this.consumer = new EventConsumer(
      connection,
      inbox,
      {
        name,
        queue: NOTIFICATIONS_QUEUE,
        prefetch: 20,
        handle: async (event) => {
          await recordNotifications.execute(event);
        },
      },
      {
        onOutcome: (outcome, eventType) =>
          metrics.eventsConsumed.inc({ consumer: name, event_type: eventType, outcome }),
      },
    );
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.consumer.start();
  }

  async onModuleDestroy(): Promise<void> {
    await this.consumer.stop();
  }
}
