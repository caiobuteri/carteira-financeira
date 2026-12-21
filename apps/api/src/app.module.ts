import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AppConfigModule } from './config/app-config.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { JwtAuthGuard } from './modules/identity/http/jwt-auth.guard.js';
import { NotificationsHttpModule } from './modules/notifications/notifications.module.js';
import { OnboardingModule } from './modules/onboarding/onboarding.module.js';
import { WalletModule } from './modules/wallet/wallet.module.js';
import { HealthModule } from './observability/health/health.module.js';
import { LoggingModule } from './observability/logging/logging.module.js';
import { MetricsModule } from './observability/metrics/metrics.module.js';
import { OpsServer } from './observability/metrics/ops-server.js';
import { ProblemDetailsFilter } from './shared/http/problem-details.filter.js';
import { RateLimitModule } from './shared/http/rate-limit.js';
import { IdempotencyModule } from './shared/idempotency/idempotency.module.js';
import { DatabaseModule } from './shared/infrastructure/database/database.module.js';
import { OutboxModule } from './shared/infrastructure/outbox/outbox.module.js';
import { SharedModule } from './shared/shared.module.js';

/** Módulo raiz do processo HTTP (a API). O worker tem o próprio módulo raiz. */
@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    MetricsModule,
    DatabaseModule,
    SharedModule,
    OutboxModule,
    IdempotencyModule,
    RateLimitModule,
    HealthModule,
    IdentityModule,
    WalletModule,
    OnboardingModule,
    NotificationsHttpModule,
  ],
  providers: [
    OpsServer,
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    // A ordem importa: o rate limit roda antes da autenticação, então até
    // requisições com token inválido contam para o limite.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
