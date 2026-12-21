/**
 * Categoria de um erro de negócio. A camada HTTP traduz a categoria em status
 * (o domínio não conhece HTTP).
 */
export type DomainErrorKind =
  'validation' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'business_rule';

/**
 * Erro de negócio esperado (ex.: saldo insuficiente). Declara um código estável,
 * que faz parte do contrato com o cliente, e uma categoria.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly kind: DomainErrorKind;

  constructor(
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}
