import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { isSpanContextValid, trace } from '@opentelemetry/api';
import type { Request, Response } from 'express';
import { Metrics } from '../../observability/metrics/metrics.js';
import { DomainError, type DomainErrorKind } from '../domain/domain-error.js';
import { problemType, type ProblemDetails } from './problem-details.js';
import { RequestValidationError } from './request-validation.error.js';

const STATUS_BY_KIND: Record<DomainErrorKind, HttpStatus> = {
  validation: HttpStatus.BAD_REQUEST,
  unauthorized: HttpStatus.UNAUTHORIZED,
  forbidden: HttpStatus.FORBIDDEN,
  not_found: HttpStatus.NOT_FOUND,
  conflict: HttpStatus.CONFLICT,
  business_rule: HttpStatus.UNPROCESSABLE_ENTITY,
};

const TITLE_BY_STATUS: Readonly<Record<number, string>> = {
  400: 'Requisição inválida',
  401: 'Não autenticado',
  403: 'Acesso negado',
  404: 'Recurso não encontrado',
  405: 'Método não permitido',
  409: 'Conflito',
  413: 'Payload muito grande',
  415: 'Tipo de conteúdo não suportado',
  422: 'Regra de negócio violada',
  429: 'Muitas requisições',
  500: 'Erro interno',
  503: 'Serviço indisponível',
};

const CODE_BY_STATUS: Readonly<Record<number, string>> = {
  400: 'bad-request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not-found',
  405: 'method-not-allowed',
  409: 'conflict',
  413: 'payload-too-large',
  415: 'unsupported-media-type',
  422: 'unprocessable-entity',
  429: 'too-many-requests',
  500: 'internal-error',
  503: 'service-unavailable',
};

function problem(
  status: number,
  code: string,
  detail: string,
  extensions: Readonly<Record<string, unknown>> = {},
): ProblemDetails {
  return {
    type: problemType(code),
    title: TITLE_BY_STATUS[status] ?? 'Erro',
    status,
    code,
    detail,
    ...extensions,
  };
}

function httpExceptionMessage(exception: HttpException): string {
  const body = exception.getResponse();
  if (typeof body === 'string') return body;
  const message = (body as { message?: unknown }).message;
  if (Array.isArray(message)) return message.join('; ');
  return typeof message === 'string' ? message : exception.message;
}

function currentTraceId(): string | undefined {
  const spanContext = trace.getActiveSpan()?.spanContext();
  return spanContext && isSpanContextValid(spanContext) ? spanContext.traceId : undefined;
}

/**
 * Filtro global: todo erro vira Problem Details. Erros de negócio são mapeados
 * pela categoria; erros inesperados viram 500 sem vazar detalhes internos
 * (o stack vai para o log, correlacionado pelo requestId/traceId).
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  constructor(private readonly metrics: Metrics) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: string }>();
    const response = http.getResponse<Response>();

    const body: ProblemDetails = {
      ...this.toProblem(exception),
      instance: request.originalUrl,
      requestId: request.id === undefined ? undefined : String(request.id),
      traceId: currentTraceId(),
    };

    // Um ponto só para medir negócio (insufficient-funds), segurança (invalid-credentials,
    // refresh-token-reused, too-many-requests) e falhas internas.
    this.metrics.apiErrors.inc({ code: body.code, status: String(body.status) });

    if (body.status >= 500) {
      this.logger.error({ err: exception }, 'Erro não tratado na requisição');
    }
    if (response.headersSent) return;

    response.status(body.status).type('application/problem+json').json(body);
  }

  private toProblem(exception: unknown): ProblemDetails {
    if (exception instanceof RequestValidationError) {
      return problem(400, 'validation-error', exception.message, {
        errors: exception.violations,
      });
    }

    if (exception instanceof DomainError) {
      return problem(STATUS_BY_KIND[exception.kind], exception.code, exception.message, exception.details);
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return problem(status, CODE_BY_STATUS[status] ?? `http-${status}`, httpExceptionMessage(exception));
    }

    return problem(
      HttpStatus.INTERNAL_SERVER_ERROR,
      'internal-error',
      'Ocorreu um erro inesperado. Informe o requestId ao suporte.',
    );
  }
}
