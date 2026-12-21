import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RabbitMQContainer } from '@testcontainers/rabbitmq';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    /** null quando a suíte não sobe o broker (a API em si não fala com o RabbitMQ). */
    rabbitmqUrl: string | null;
  }
}

/** Mesmas imagens do docker-compose: os testes rodam contra as versões de produção. */
const POSTGRES_IMAGE = 'postgres:18-alpine';
const RABBITMQ_IMAGE = 'rabbitmq:4.4-management-alpine';
const API_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Global setup do Vitest: sobe containers descartáveis uma vez por execução,
 * aplica as migrations com o mesmo comando do deploy (`prisma migrate deploy`)
 * e entrega as URLs aos testes via provide/inject. No fim, derruba tudo.
 */
export function withContainers({ rabbitmq }: { rabbitmq: boolean }) {
  return async function setup(project: TestProject): Promise<() => Promise<void>> {
    const [postgres, broker] = await Promise.all([
      new PostgreSqlContainer(POSTGRES_IMAGE).withDatabase('carteira_test').start(),
      rabbitmq ? new RabbitMQContainer(RABBITMQ_IMAGE).start() : Promise.resolve(null),
    ]);

    const databaseUrl = postgres.getConnectionUri();
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
      cwd: API_ROOT,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    });

    project.provide('databaseUrl', databaseUrl);
    project.provide('rabbitmqUrl', broker?.getAmqpUrl() ?? null);

    return async () => {
      await Promise.all([postgres.stop(), broker?.stop()]);
    };
  };
}
