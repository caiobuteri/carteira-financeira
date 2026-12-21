import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../../config/app-config.js';
import { Money } from '../domain/money.js';
import { AmountLimitExceededError, InvalidAmountError } from '../domain/wallet.errors.js';

/** Limites por operação (configuráveis): valor positivo e teto por depósito/transferência. */
@Injectable()
export class TransactionLimits {
  constructor(private readonly config: AppConfig) {}

  depositAmount(cents: number): Money {
    return this.validate(cents, this.config.wallet.depositMaxCents);
  }

  transferAmount(cents: number): Money {
    return this.validate(cents, this.config.wallet.transferMaxCents);
  }

  private validate(cents: number, maxCents: number): Money {
    const amount = Money.fromCents(cents);
    if (!amount.isPositive()) throw new InvalidAmountError();

    const max = Money.fromCents(maxCents);
    if (amount.isGreaterThan(max)) throw new AmountLimitExceededError(maxCents, max.format());
    return amount;
  }
}
