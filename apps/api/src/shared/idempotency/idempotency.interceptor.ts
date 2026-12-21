import { createHash } from 'node:crypto';
import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants.js';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { UnitOfWork } from '../application/unit-of-work.js';
import type { AuthenticatedRequest } from '../http/auth.js';
import { IdempotencyKeyInvalidError, IdempotencyKeyRequiredError } from './idempotency.errors.js';
import { IdempotencyStore } from './idempotency.store.js';

const KEY_FORMAT = /^[\x21-\x7E]{8,255}$/;
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';

/**
 * Executa a rota dentro de uma Unit of Work que começa reservando a chave de
 * idempotência. O caso de uso chamado pela rota participa da mesma transação
 * (propagação REQUIRED), então chave e operação são confirmadas juntas.
 *
 * - Chave nova: executa e guarda a resposta.
 * - Chave repetida com o mesmo payload: devolve a resposta original, sem reexecutar.
 * - Chave repetida com outro payload: 422.
 * - Falhas (ex.: saldo insuficiente) não ficam memorizadas: nada aconteceu, então
 *   repetir com a mesma chave é seguro e pode dar certo depois.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly store: IdempotencyStore,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();

    const key = request.header(IDEMPOTENCY_KEY_HEADER);
    if (key === undefined) throw new IdempotencyKeyRequiredError();
    if (!KEY_FORMAT.test(key)) throw new IdempotencyKeyInvalidError();

    const userId = request.user?.id;
    if (!userId) throw new Error('@Idempotent exige uma rota autenticada (chaves são por usuário)');

    const requestHash = fingerprint(request);
    const successStatus =
      this.reflector.get<number | undefined>(HTTP_CODE_METADATA, context.getHandler()) ??
      (request.method === 'POST' ? 201 : 200);

    return from(
      this.uow.run(async () => {
        const reservation = await this.store.reserve({ userId, key, requestHash });
        if (reservation.kind === 'replay') {
          response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
          return reservation.body;
        }

        const body = await lastValueFrom(next.handle(), { defaultValue: undefined });
        await this.store.complete({ userId, key, status: successStatus, body });
        return body;
      }),
    );
  }
}

/** Método + URL + corpo canônico: a mesma chave só vale para a mesma requisição. */
function fingerprint(request: Request): string {
  return createHash('sha256')
    .update(`${request.method} ${request.originalUrl}\n${canonicalJson(request.body)}`)
    .digest('hex');
}

/** JSON com chaves ordenadas: o mesmo payload com os campos em outra ordem gera o mesmo hash. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const fields = Object.keys(record)
      .sort()
      .map((field) => `${JSON.stringify(field)}:${canonicalJson(record[field])}`);
    return `{${fields.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
