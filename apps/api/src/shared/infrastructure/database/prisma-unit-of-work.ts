import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../../../config/app-config.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { UnitOfWork } from '../../application/unit-of-work.js';
import { isRetryableTransactionError } from './prisma-errors.js';
import { PrismaService } from './prisma.service.js';

const MAX_ATTEMPTS = 3;

/**
 * Unit of Work sobre transações interativas do Prisma.
 *
 * A transação corrente fica em um AsyncLocalStorage: os repositórios pedem
 * `client` e recebem automaticamente o cliente da transação em andamento, sem
 * que os casos de uso precisem repassar o objeto de transação.
 *
 * Isolamento READ COMMITTED (padrão do PostgreSQL) somado a locks explícitos
 * (SELECT ... FOR UPDATE) onde há disputa por saldo.
 */
@Injectable()
export class PrismaUnitOfWork extends UnitOfWork {
  private readonly logger = new Logger(PrismaUnitOfWork.name);
  private readonly storage = new AsyncLocalStorage<Prisma.TransactionClient>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {
    super();
  }

  /** Cliente da transação corrente; fora de uma Unit of Work, o cliente raiz (autocommit). */
  get client(): Prisma.TransactionClient {
    return this.storage.getStore() ?? this.prisma;
  }

  /** Para operações que só fazem sentido dentro de transação, como SELECT ... FOR UPDATE. */
  get transactionClient(): Prisma.TransactionClient {
    const tx = this.storage.getStore();
    if (!tx) {
      throw new Error('Esta operação exige uma Unit of Work ativa: lock fora de transação não protege nada.');
    }
    return tx;
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    // Propagação REQUIRED: chamada aninhada participa da transação existente.
    if (this.storage.getStore()) return work();

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction((tx) => this.storage.run(tx, work), {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 5_000,
          timeout: this.config.database.transactionTimeoutMs,
        });
      } catch (error) {
        // Rede de segurança: com locks em ordem determinística deadlocks não deveriam
        // ocorrer, mas se ocorrerem a transação inteira é repetida (o bloco não tem efeitos externos).
        if (attempt >= MAX_ATTEMPTS || !isRetryableTransactionError(error)) throw error;

        const delayMs = 20 * 2 ** attempt + Math.floor(Math.random() * 20);
        this.logger.warn({ attempt, delayMs }, 'Transação abortada por conflito; repetindo');
        await sleep(delayMs);
      }
    }
  }
}
