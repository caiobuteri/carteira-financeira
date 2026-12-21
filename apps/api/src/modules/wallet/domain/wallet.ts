import { Money } from './money.js';
import { InsufficientFundsError } from './wallet.errors.js';

/**
 * Carteira de um usuário, com o saldo materializado. O saldo é um cache do ledger
 * (a soma dos lançamentos da carteira): é atualizado na mesma transação que grava
 * os lançamentos, sob lock da linha, e nunca fica negativo.
 */
export class Wallet {
  private constructor(
    readonly id: string,
    readonly ownerId: string,
    private currentBalance: Money,
  ) {}

  static open(params: { id: string; ownerId: string }): Wallet {
    return new Wallet(params.id, params.ownerId, Money.ZERO);
  }

  static restore(params: { id: string; ownerId: string; balance: Money }): Wallet {
    return new Wallet(params.id, params.ownerId, params.balance);
  }

  get balance(): Money {
    return this.currentBalance;
  }

  canAfford(amount: Money): boolean {
    return !amount.isGreaterThan(this.currentBalance);
  }

  debit(amount: Money): void {
    if (!this.canAfford(amount)) throw new InsufficientFundsError();
    this.currentBalance = this.currentBalance.subtract(amount);
  }

  credit(amount: Money): void {
    this.currentBalance = this.currentBalance.add(amount);
  }
}
