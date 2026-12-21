import { DomainError } from '../../../shared/domain/domain-error.js';

export class InvalidEmailError extends DomainError {
  readonly code = 'invalid-email';
  readonly kind = 'validation';

  constructor() {
    super('E-mail inválido.');
  }
}

export class InvalidCpfError extends DomainError {
  readonly code = 'invalid-cpf';
  readonly kind = 'validation';

  constructor() {
    super('CPF inválido.');
  }
}

export class InvalidNameError extends DomainError {
  readonly code = 'invalid-name';
  readonly kind = 'validation';

  constructor() {
    super('O nome deve ter entre 2 e 120 caracteres.');
  }
}

/**
 * Mensagem única para e-mail ou CPF: não informa qual dos dois já existe.
 * (O cadastro sempre permite alguma enumeração; o rate limit a torna cara.)
 */
export class UserAlreadyExistsError extends DomainError {
  readonly code = 'user-already-exists';
  readonly kind = 'conflict';

  constructor() {
    super('Já existe uma conta com este e-mail ou CPF.');
  }
}
