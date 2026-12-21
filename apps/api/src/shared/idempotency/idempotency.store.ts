import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaUnitOfWork } from '../infrastructure/database/prisma-unit-of-work.js';
import { IdempotencyKeyInProgressError, IdempotencyKeyReusedError } from './idempotency.errors.js';

export type Reservation =
  | { readonly kind: 'acquired' }
  | { readonly kind: 'replay'; readonly status: number; readonly body: unknown };

interface KeyRef {
  readonly userId: string;
  readonly key: string;
}

/**
 * Chaves de idempotência gravadas na mesma transação da operação protegida:
 * se a operação falhar, a chave some junto (rollback) e o cliente pode tentar
 * de novo; se ela for confirmada, a resposta fica guardada para replays.
 */
@Injectable()
export class IdempotencyStore {
  constructor(private readonly uow: PrismaUnitOfWork) {}

  /**
   * ON CONFLICT DO NOTHING: uma segunda requisição com a mesma chave espera a
   * primeira terminar (o índice único bloqueia até o commit ou rollback dela). Se a
   * primeira confirmou, a linha existe e a resposta é reaproveitada; se falhou, a
   * linha não existe e esta segue normalmente. Sem exceção de unique violation, a
   * transação continua utilizável.
   */
  async reserve(ref: KeyRef & { readonly requestHash: string }): Promise<Reservation> {
    const tx = this.uow.transactionClient;
    const inserted = await tx.$executeRaw`
      INSERT INTO idempotency_keys (user_id, key, request_hash)
      VALUES (${ref.userId}::uuid, ${ref.key}, ${ref.requestHash})
      ON CONFLICT (user_id, key) DO NOTHING`;
    if (inserted === 1) return { kind: 'acquired' };

    const existing = await tx.idempotencyKey.findUnique({
      where: { userId_key: { userId: ref.userId, key: ref.key } },
    });
    if (existing && existing.requestHash !== ref.requestHash) throw new IdempotencyKeyReusedError();
    if (!existing || existing.responseStatus === null) throw new IdempotencyKeyInProgressError();

    return { kind: 'replay', status: existing.responseStatus, body: existing.responseBody };
  }

  async complete(ref: KeyRef & { readonly status: number; readonly body: unknown }): Promise<void> {
    await this.uow.transactionClient.idempotencyKey.update({
      where: { userId_key: { userId: ref.userId, key: ref.key } },
      data: {
        responseStatus: ref.status,
        // Round-trip por JSON: guarda exatamente o que o cliente recebeu.
        responseBody: JSON.parse(JSON.stringify(ref.body ?? null)) as Prisma.InputJsonValue,
      },
    });
  }
}
