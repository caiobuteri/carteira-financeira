import { DomainError } from '../../../shared/domain/domain-error.js';

/** Mensagem genérica de propósito: não diz se o erro foi no e-mail ou na senha. */
export class InvalidCredentialsError extends DomainError {
  readonly code = 'invalid-credentials';
  readonly kind = 'unauthorized';

  constructor() {
    super('E-mail ou senha incorretos.');
  }
}

export class AuthenticationRequiredError extends DomainError {
  readonly code = 'authentication-required';
  readonly kind = 'unauthorized';

  constructor() {
    super('Envie o access token no header Authorization: Bearer <token>.');
  }
}

export class InvalidAccessTokenError extends DomainError {
  readonly code = 'invalid-access-token';
  readonly kind = 'unauthorized';

  constructor() {
    super('Access token inválido ou expirado.');
  }
}

export class InvalidRefreshTokenError extends DomainError {
  readonly code = 'invalid-refresh-token';
  readonly kind = 'unauthorized';

  constructor() {
    super('Sessão inválida ou expirada. Faça login novamente.');
  }
}

export class RefreshTokenReusedError extends DomainError {
  readonly code = 'refresh-token-reused';
  readonly kind = 'unauthorized';

  constructor() {
    super(
      'Sessão encerrada por segurança: este token de renovação já havia sido usado. Faça login novamente.',
    );
  }
}

export class UserNotFoundError extends DomainError {
  readonly code = 'user-not-found';
  readonly kind = 'not_found';

  constructor() {
    super('Usuário não encontrado.');
  }
}
