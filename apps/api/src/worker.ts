import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { WorkerModule } from './worker/worker.module.js';

/**
 * Processo worker: relay do outbox, consumidores do RabbitMQ e limpeza periódica.
 * Sem servidor HTTP de negócio; SIGTERM encerra de forma graciosa (termina o
 * lote/mensagem em andamento antes de fechar as conexões).
 */
async function bootstrap(): Promise<void> {
  // Identifica o processo nos logs, métricas e traces (a imagem é a mesma da API).
  process.env.SERVICE_NAME ??= 'carteira-worker';
  // Rodando fora do Docker, API e worker dividem a máquina: portas de métricas diferentes.
  process.env.METRICS_PORT ??= '9465';

  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
}

await bootstrap();
