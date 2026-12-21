/** Violação de validação de um campo da requisição. */
export interface FieldViolation {
  readonly field: string;
  readonly message: string;
}

/**
 * Corpo de erro padronizado (Problem Details, RFC 9457 — sucessora da RFC 7807).
 * `code` é o identificador estável que o cliente usa para decidir o que fazer.
 */
export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly code: string;
  readonly detail?: string;
  readonly instance?: string;
  readonly requestId?: string;
  readonly traceId?: string;
  readonly errors?: readonly FieldViolation[];
  readonly [extension: string]: unknown;
}

/** URN não resolvível por design: identifica o tipo do problema sem prometer uma página de documentação. */
export function problemType(code: string): string {
  return `urn:problem:carteira:${code}`;
}
