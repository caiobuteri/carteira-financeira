import { ConsoleLogger, type INestApplicationContext, type LoggerService } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { inject } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { AppConfig } from '../../src/config/app-config.js';
import { configureHttpApp } from '../../src/shared/http/configure-http-app.js';
import { WorkerModule } from '../../src/worker/worker.module.js';
import { testConfig } from './test-config.js';

/** TEST_LOGS=true religa os logs (útil para depurar um teste que falhou). */
const VERBOSE = process.env.TEST_LOGS === 'true';

const noop = (): void => undefined;
const silentLogger: LoggerService = {
  log: noop,
  error: noop,
  warn: noop,
  debug: noop,
  verbose: noop,
  fatal: noop,
};

/**
 * Sem isso, o @nestjs/testing imprime todo log de erro, inclusive os esperados
 * (ex.: o teste que manda uma mensagem malformada para a DLQ de propósito).
 */
const testLogger = (): LoggerService => (VERBOSE ? new ConsoleLogger() : silentLogger);

/** Configuração de teste apontando para os containers que o global setup subiu. */
export function containerConfig(overrides: Record<string, string> = {}): AppConfig {
  return testConfig({
    LOG_LEVEL: VERBOSE ? 'debug' : 'silent',
    DATABASE_URL: inject('databaseUrl'),
    RABBITMQ_URL: inject('rabbitmqUrl') ?? 'amqp://localhost:5672',
    // Porta 0: o sistema escolhe uma livre (pode haver mais de uma instância por processo).
    METRICS_PORT: '0',
    // Folga para os testes de concorrência terem paralelismo real no banco.
    DATABASE_POOL_MAX: '20',
    ...overrides,
  });
}

/**
 * A API completa, com a mesma configuração HTTP do main.ts (prefixo, pipes, helmet,
 * filtro de erros, guards). Não abre porta: o supertest fala direto com o servidor.
 */
export async function createTestApp(overrides: Record<string, string> = {}): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .setLogger(testLogger())
    .overrideProvider(AppConfig)
    .useValue(containerConfig(overrides))
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureHttpApp(app);
  await app.init();
  return app;
}

/** O worker completo (relay do outbox, consumidores e limpeza), como no processo real. */
export async function createTestWorker(
  overrides: Record<string, string> = {},
): Promise<INestApplicationContext> {
  const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] })
    .setLogger(testLogger())
    .overrideProvider(AppConfig)
    .useValue(containerConfig({ OUTBOX_POLL_INTERVAL_MS: '100', ...overrides }))
    .compile();

  return moduleRef.init();
}
