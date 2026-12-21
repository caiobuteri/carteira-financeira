import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { IDEMPOTENCY_KEY_HEADER, IdempotencyInterceptor } from './idempotency.interceptor.js';

/** Torna a rota idempotente: exige o header Idempotency-Key e reaproveita respostas. */
export function Idempotent(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: IDEMPOTENCY_KEY_HEADER,
      required: true,
      description:
        'Chave única por operação (ex.: um UUID gerado pelo cliente). Repetir a requisição com a mesma chave devolve a resposta original, sem executar de novo (header Idempotent-Replayed: true).',
      schema: { type: 'string', minLength: 8, maxLength: 255 },
    }),
  );
}
