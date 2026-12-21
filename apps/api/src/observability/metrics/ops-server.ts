import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { Metrics } from './metrics.js';

export interface ReadinessCheck {
  readonly name: string;
  /** Deve rejeitar se a dependência estiver indisponível. */
  readonly check: () => Promise<unknown>;
}

/** Token para cada processo registrar as próprias verificações de prontidão. */
export const READINESS_CHECKS = Symbol('READINESS_CHECKS');

const CHECK_TIMEOUT_MS = 1_500;

/**
 * Servidor de operação, numa porta interna (METRICS_PORT):
 * - GET /metrics: formato Prometheus;
 * - GET /health/live e /health/ready: só quando o processo registra verificações
 *   (caso do worker, que não tem servidor HTTP de negócio; a API usa o Terminus).
 */
@Injectable()
export class OpsServer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OpsServer.name);
  private server?: Server;

  constructor(
    private readonly metrics: Metrics,
    private readonly config: AppConfig,
    @Optional() @Inject(READINESS_CHECKS) private readonly checks: readonly ReadinessCheck[] = [],
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const server = createServer((req, res) => {
      this.handle(req, res).catch((error: unknown) => {
        this.logger.error({ err: error }, 'Falha no servidor de operação');
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.config.metrics.port, '0.0.0.0', () => resolve());
    });
    this.logger.log({ port: this.address() }, 'Servidor de métricas no ar');
  }

  async onApplicationShutdown(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  /** Porta efetiva (útil nos testes, que usam porta 0). */
  address(): number | undefined {
    const address = this.server?.address();
    return typeof address === 'object' && address ? address.port : undefined;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = req.url?.split('?')[0];
    if (req.method !== 'GET') return this.send(res, 405, 'text/plain', 'Method Not Allowed');

    if (path === '/metrics') {
      return this.send(res, 200, this.metrics.registry.contentType, await this.metrics.registry.metrics());
    }
    if (this.checks.length > 0 && path === '/health/live') {
      return this.send(res, 200, 'application/json', JSON.stringify({ status: 'ok' }));
    }
    if (this.checks.length > 0 && path === '/health/ready') {
      const results = await Promise.all(this.checks.map((check) => this.run(check)));
      const ready = results.every((result) => result.status === 'up');
      return this.send(
        res,
        ready ? 200 : 503,
        'application/json',
        JSON.stringify({ status: ready ? 'ok' : 'error', checks: results }),
      );
    }
    return this.send(res, 404, 'text/plain', 'Not Found');
  }

  private async run(
    check: ReadinessCheck,
  ): Promise<{ name: string; status: 'up' | 'down'; message?: string }> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        check.check(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`sem resposta em ${CHECK_TIMEOUT_MS}ms`)),
            CHECK_TIMEOUT_MS,
          );
        }),
      ]);
      return { name: check.name, status: 'up' };
    } catch (error) {
      return { name: check.name, status: 'down', message: error instanceof Error ? error.message : 'erro' };
    } finally {
      clearTimeout(timer);
    }
  }

  private send(res: ServerResponse, status: number, contentType: string, body: string): void {
    res.writeHead(status, { 'Content-Type': contentType });
    res.end(body);
  }
}
