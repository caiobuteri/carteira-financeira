import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { z } from 'zod';

export const problemDetailsSchema = z
  .object({
    type: z.string().meta({ example: 'urn:problem:carteira:insufficient-funds' }),
    title: z.string().meta({ example: 'Regra de negócio violada' }),
    status: z.number().int().meta({ example: 422 }),
    code: z.string().meta({ description: 'Código estável do erro.', example: 'insufficient-funds' }),
    detail: z.string().optional(),
    instance: z.string().optional().meta({ example: '/api/v1/transfers' }),
    requestId: z.string().optional(),
    traceId: z.string().optional(),
    errors: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
  })
  .meta({ id: 'ProblemDetails', description: 'Erro no formato RFC 9457 (application/problem+json).' });

const DESCRIPTIONS: Readonly<Record<number, string>> = {
  400: 'Requisição inválida (corpo, parâmetros ou header ausente).',
  401: 'Não autenticado: access token ausente, inválido ou expirado.',
  403: 'Autenticado, mas sem permissão para esta operação.',
  404: 'Recurso não encontrado.',
  409: 'Conflito com o estado atual do recurso.',
  422: 'Regra de negócio violada (ex.: saldo insuficiente).',
  429: 'Limite de requisições excedido (veja o header Retry-After).',
};

/** Documenta as respostas de erro (Problem Details) de uma rota. */
export function ApiProblems(...statuses: number[]): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({
        status,
        description: DESCRIPTIONS[status] ?? 'Erro.',
        standardSchema: problemDetailsSchema,
      }),
    ),
  );
}
