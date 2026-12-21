import { RequestMethod, StandardSchemaValidationPipe, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { z } from 'zod';
import { AppConfig } from '../../config/app-config.js';
import { httpMetricsMiddleware } from '../../observability/metrics/http-metrics.middleware.js';
import { Metrics } from '../../observability/metrics/metrics.js';
import { RequestValidationError } from './request-validation.error.js';
import { setupSwagger } from './swagger.js';

/**
 * Configuração HTTP compartilhada entre o `main.ts` e os testes E2E, para que
 * os testes exercitem exatamente a mesma pilha (prefixo, pipes, segurança).
 */
export function configureHttpApp(app: NestExpressApplication): void {
  const config = app.get(AppConfig);

  app.useLogger(app.get(Logger));
  z.config(z.locales.ptBR());

  // Atrás de um proxy (nginx), o IP real do cliente vem do X-Forwarded-For.
  app.set('trust proxy', config.http.trustProxy);
  app.use(
    helmet({
      // HSTS e upgrade para HTTPS só fazem sentido atrás de TLS. Em localhost o navegador
      // guardaria o HSTS e passaria a forçar HTTPS em qualquer projeto local.
      hsts: config.http.enforceHttps,
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: config.http.enforceHttps ? [] : null },
      },
    }),
  );
  app.use(httpMetricsMiddleware(app.get(Metrics)));
  app.use(cookieParser());
  // Payloads desta API são pequenos: limite baixo reduz superfície de abuso.
  app.useBodyParser('json', { limit: '16kb' });
  app.enableCors({ origin: [...config.http.corsOrigins], credentials: true });

  app.setGlobalPrefix('api', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) => RequestValidationError.fromIssues(issues),
    }),
  );

  app.enableShutdownHooks();

  if (config.http.swaggerEnabled) setupSwagger(app);
}
