import { DomainError } from '../domain/domain-error.js';

export class IdempotencyKeyRequiredError extends DomainError {
  readonly code = 'idempotency-key-required';
  readonly kind = 'validation';

  constructor() {
    super('Operações que movem dinheiro exigem o header Idempotency-Key (ex.: um UUID por operação).');
  }
}

export class IdempotencyKeyInvalidError extends DomainError {
  readonly code = 'idempotency-key-invalid';
  readonly kind = 'validation';

  constructor() {
    super('O header Idempotency-Key deve ter de 8 a 255 caracteres ASCII visíveis.');
  }
}

export class IdempotencyKeyReusedError extends DomainError {
  readonly code = 'idempotency-key-reused';
  readonly kind = 'business_rule';

  constructor() {
    super('Esta Idempotency-Key já foi usada com outra requisição. Gere uma nova chave para cada operação.');
  }
}

export class IdempotencyKeyInProgressError extends DomainError {
  readonly code = 'idempotency-key-in-progress';
  readonly kind = 'conflict';

  constructor() {
    super('Já existe uma requisição em andamento com esta Idempotency-Key. Tente novamente em instantes.');
  }
}
