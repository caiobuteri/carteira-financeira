import type { LedgerTransaction, TransactionStatus, TransactionType } from '../domain/ledger-transaction.js';
import type { Money } from '../domain/money.js';

/** Uma transação vista por um dos participantes (sentido e contraparte dependem de quem olha). */
export interface TransactionView {
  readonly id: string;
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly amount: Money;
  readonly direction: 'credit' | 'debit';
  readonly description: string | null;
  readonly counterparty: { readonly name: string } | null;
  readonly reversesId: string | null;
  readonly reversedAt: Date | null;
  readonly createdAt: Date;
}

/** Resultado das operações que movem dinheiro: a transação e o saldo de quem a executou. */
export interface MoneyMovementResult {
  readonly transaction: TransactionView;
  readonly balance: Money;
}

export function viewOf(
  transaction: LedgerTransaction,
  viewerWalletId: string,
  counterpartyName: string | null,
): TransactionView {
  return {
    id: transaction.id,
    type: transaction.type,
    status: transaction.status,
    amount: transaction.amount,
    direction: transaction.destinationWalletId === viewerWalletId ? 'credit' : 'debit',
    description: transaction.description,
    counterparty: counterpartyName === null ? null : { name: counterpartyName },
    reversesId: transaction.reversesId,
    reversedAt: transaction.reversedAt,
    createdAt: transaction.createdAt,
  };
}
