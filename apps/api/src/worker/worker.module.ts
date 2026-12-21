import { Module } from '@nestjs/common';
import { AppConfigModule } from '../config/app-config.module.js';
import { NotificationsWorkerModule } from '../modules/notifications/notifications.module.js';
import { LoggingModule } from '../observability/logging/logging.module.js';
import { MetricsModule } from '../observability/metrics/metrics.module.js';
import { OpsServer, READINESS_CHECKS, type ReadinessCheck } from '../observability/metrics/ops-server.js';
import { DatabaseModule } from '../shared/infrastructure/database/database.module.js';
import { PrismaService } from '../shared/infrastructure/database/prisma.service.js';
import {
  EventPublisher,
  RabbitMqEventPublisher,
} from '../shared/infrastructure/messaging/event-publisher.js';
import { MessagingModule } from '../shared/infrastructure/messaging/messaging.module.js';
import { RabbitMqConnection } from '../shared/infrastructure/messaging/rabbitmq.connection.js';
import { OutboxMetrics } from '../shared/infrastructure/outbox/outbox-metrics.js';
import { OutboxRelay } from '../shared/infrastructure/outbox/outbox-relay.js';
import { SharedModule } from '../shared/shared.module.js';
import { HousekeepingJob } from './housekeeping.job.js';

/**
 * Raiz do processo worker: mesma base de código e imagem da API, outro processo.
 * Assim o trabalho assíncrono escala (e falha) de forma independente do HTTP.
 */
@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    MetricsModule,
    DatabaseModule,
    SharedModule,
    MessagingModule,
    NotificationsWorkerModule,
  ],
  providers: [
    { provide: EventPublisher, useClass: RabbitMqEventPublisher },
    OutboxRelay,
    OutboxMetrics,
    HousekeepingJob,
    OpsServer,
    {
      // Pronto = consegue fazer o seu trabalho: ler/gravar no banco e falar com o broker.
      provide: READINESS_CHECKS,
      inject: [PrismaService, RabbitMqConnection],
      useFactory: (prisma: PrismaService, rabbit: RabbitMqConnection): ReadinessCheck[] => [
        { name: 'database', check: () => prisma.$queryRaw`SELECT 1` },
        {
          name: 'rabbitmq',
          check: async () => {
            if (!rabbit.isConnected()) throw new Error('sem conexão com o broker');
          },
        },
      ],
    },
  ],
})
export class WorkerModule {}
