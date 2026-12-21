import type { FieldViolation } from './problem-details.js';

/** Formato mínimo de uma issue do Standard Schema (Zod, Valibot, ArkType...). */
interface SchemaIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
}

/** Entrada HTTP inválida (corpo, query ou parâmetro de rota). Vira um 400 com a lista de campos. */
export class RequestValidationError extends Error {
  constructor(readonly violations: readonly FieldViolation[]) {
    super('A requisição contém dados inválidos.');
    this.name = 'RequestValidationError';
  }

  static fromIssues(issues: readonly SchemaIssue[]): RequestValidationError {
    return new RequestValidationError(
      issues.map((issue) => ({
        field:
          (issue.path ?? [])
            .map((segment) => String(typeof segment === 'object' ? segment.key : segment))
            .join('.') || '(corpo)',
        message: issue.message,
      })),
    );
  }
}
