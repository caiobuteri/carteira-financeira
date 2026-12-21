import { DomainError } from '../../../shared/domain/domain-error.js';

export class InvalidAmountError extends DomainError {
  readonly code = 'invalid-amount';
  readonly kind = 'validation';

  constructor() {
    super('O valor deve ser um número inteiro e positivo de centavos.');
  }
}

export class AmountLimitExceededError extends DomainError {
  readonly code = 'amount-limit-exceeded';
  readonly kind = 'business_rule';

  constructor(maxAmountCents: number, formattedMax: string) {
    super(`O valor máximo por operação é ${formattedMax}.`, { maxAmountCents });
  }
}

/** Sem detalhes de saldo no erro: o titular consulta o próprio saldo em GET /wallet. */
export class InsufficientFundsError extends DomainError {
  readonly code = 'insufficient-funds';
  readonly kind = 'business_rule';

  constructor() {
    super('Saldo insuficiente para esta operação.');
  }
}

export class SelfTransferError extends DomainError {
  readonly code = 'self-transfer';
  readonly kind = 'business_rule';

  constructor() {
    super('Não é possível transferir para a própria carteira.');
  }
}

export class RecipientNotFoundError extends DomainError {
  readonly code = 'recipient-not-found';
  readonly kind = 'business_rule';

  constructor() {
    super('Nenhum usuário encontrado com este e-mail ou CPF.');
  }
}

export class WalletNotFoundError extends DomainError {
  readonly code = 'wallet-not-found';
  readonly kind = 'not_found';

  constructor() {
    super('Carteira não encontrada.');
  }
}

/** Também usado quando a transação existe mas o usuário não participa dela: não revela a existência. */
export class TransactionNotFoundError extends DomainError {
  readonly code = 'transaction-not-found';
  readonly kind = 'not_found';

  constructor() {
    super('Transação não encontrada.');
  }
}

export class TransactionNotReversibleError extends DomainError {
  readonly code = 'transaction-not-reversible';
  readonly kind = 'business_rule';

  constructor() {
    super('Apenas transferências podem ser estornadas.');
  }
}

export class ReversalForbiddenError extends DomainError {
  readonly code = 'reversal-forbidden';
  readonly kind = 'forbidden';

  constructor() {
    super('Apenas quem enviou a transferência pode solicitar o estorno.');
  }
}

export class TransactionAlreadyReversedError extends DomainError {
  readonly code = 'transaction-already-reversed';
  readonly kind = 'conflict';

  constructor() {
    super('Esta transferência já foi estornada.');
  }
}

export class ReversalWindowExpiredError extends DomainError {
  readonly code = 'reversal-window-expired';
  readonly kind = 'business_rule';

  constructor(deadline: Date) {
    super('O prazo para solicitar o estorno desta transferência terminou.', {
      deadline: deadline.toISOString(),
    });
  }
}

export class ReversalInsufficientFundsError extends DomainError {
  readonly code = 'reversal-insufficient-funds';
  readonly kind = 'business_rule';

  constructor() {
    super('O destinatário não tem saldo suficiente para devolver o valor; o estorno não pode ser feito.');
  }
}
