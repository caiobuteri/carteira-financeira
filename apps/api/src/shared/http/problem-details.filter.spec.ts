import type { ArgumentsHost } from '@nestjs/common';
import { ForbiddenException, HttpStatus, NotFoundException } from '@nestjs/common';
import { testConfig } from '../../../test/support/test-config.js';
import { Metrics } from '../../observability/metrics/metrics.js';
import { DomainError, type DomainErrorKind } from '../domain/domain-error.js';
import { ProblemDetailsFilter } from './problem-details.filter.js';
import { RequestValidationError } from './request-validation.error.js';

const metrics = new Metrics(testConfig());

class SampleError extends DomainError {
  readonly code = 'sample-error';
  constructor(readonly kind: DomainErrorKind) {
    super('mensagem de negócio', { extra: 42 });
  }
}

function invoke(exception: unknown) {
  const response = {
    headersSent: false,
    statusCode: 0,
    contentType: '',
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    type(value: string) {
      this.contentType = value;
      return this;
    },
    json(value: unknown) {
      this.body = value;
      return this;
    },
  };
  const request = { originalUrl: '/api/v1/recurso', id: 'req-1' };
  const host = {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ArgumentsHost;

  new ProblemDetailsFilter(metrics).catch(exception, host);
  return response as typeof response & { body: Record<string, unknown> };
}

describe('ProblemDetailsFilter', () => {
  it.each<[DomainErrorKind, number]>([
    ['validation', 400],
    ['unauthorized', 401],
    ['forbidden', 403],
    ['not_found', 404],
    ['conflict', 409],
    ['business_rule', 422],
  ])('mapeia erro de domínio da categoria %s para %i', (kind, status) => {
    const response = invoke(new SampleError(kind));

    expect(response.statusCode).toBe(status);
    expect(response.contentType).toBe('application/problem+json');
    expect(response.body).toMatchObject({
      type: 'urn:problem:carteira:sample-error',
      code: 'sample-error',
      status,
      detail: 'mensagem de negócio',
      instance: '/api/v1/recurso',
      requestId: 'req-1',
      extra: 42,
    });
  });

  it('lista os campos inválidos em erros de validação', () => {
    const response = invoke(
      RequestValidationError.fromIssues([
        { message: 'obrigatório', path: ['amountCents'] },
        { message: 'formato inválido', path: [{ key: 'recipient' }, 'key'] },
      ]),
    );

    expect(response.statusCode).toBe(400);
    expect(response.body.code).toBe('validation-error');
    expect(response.body.errors).toEqual([
      { field: 'amountCents', message: 'obrigatório' },
      { field: 'recipient.key', message: 'formato inválido' },
    ]);
  });

  it('preserva o status de exceções HTTP do framework', () => {
    expect(invoke(new NotFoundException('Cannot GET /x')).body).toMatchObject({
      status: 404,
      code: 'not-found',
      detail: 'Cannot GET /x',
    });
    expect(invoke(new ForbiddenException()).statusCode).toBe(HttpStatus.FORBIDDEN);
  });

  it('conta cada erro devolvido por código e status (métrica de negócio e segurança)', async () => {
    const count = async () =>
      (await metrics.apiErrors.get()).values.find(
        (value) => value.labels.code === 'sample-error' && value.labels.status === '422',
      )?.value ?? 0;
    const before = await count();

    invoke(new SampleError('business_rule'));

    expect(await count()).toBe(before + 1);
  });

  it('não vaza detalhes internos em erros inesperados', () => {
    const response = invoke(new Error('senha do banco: hunter2'));

    expect(response.statusCode).toBe(500);
    expect(response.body.code).toBe('internal-error');
    expect(JSON.stringify(response.body)).not.toContain('hunter2');
  });
});
