import { Money } from './money.js';
import { SYSTEM_WALLET_IDS } from './system-wallets.js';
import type { Wallet } from './wallet.js';
import {
  InvalidAmountError,
  ReversalForbiddenError,
  ReversalInsufficientFundsError,
  ReversalWindowExpiredError,
  SelfTransferError,
  TransactionAlreadyReversedError,
  TransactionNotReversibleError,
} from './wallet.errors.js';

export const TRANSACTION_TYPES = ['SIGNUP_BONUS', 'DEPOSIT', 'TRANSFER', 'REVERSAL'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TRANSACTION_STATUSES = ['COMPLETED', 'REVERSED'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

/** Lançamento de partida dobrada: valor com sinal (débito negativo, crédito positivo). */
export interface LedgerEntry {
  readonly walletId: string;
  readonly amount: bigint;
  /** Saldo da carteira após o lançamento; null na carteira de sistema (sem saldo materializado). */
  readonly balanceAfter: bigint | null;
}

export interface LedgerTransactionProps {
  readonly id: string;
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly amount: Money;
  readonly sourceWalletId: string;
  readonly destinationWalletId: string;
  readonly initiatedById: string;
  readonly description: string | null;
  readonly reversesId: string | null;
  readonly reversedAt: Date | null;
  readonly createdAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Uma operação de negócio no ledger. Toda movimentação gera dois lançamentos que
 * somam zero (o dinheiro sai de uma carteira e entra em outra), e nada é editado
 * ou apagado depois: correções são novas transações, como o estorno.
 *
 * As fábricas aplicam as regras e já movimentam as carteiras recebidas; o caso de
 * uso só persiste o resultado.
 */
export class LedgerTransaction {
  private constructor(
    private props: LedgerTransactionProps,
    /** Preenchido só em transações novas, para persistência; o extrato é lido por outra consulta. */
    readonly entries: readonly LedgerEntry[],
  ) {}

  /** Dinheiro entrando na plataforma (depósito ou bônus); a contrapartida é a carteira CASH_IN. */
  static cashIn(params: {
    id: string;
    type: 'DEPOSIT' | 'SIGNUP_BONUS';
    destination: Wallet;
    amount: Money;
    initiatedById: string;
    now: Date;
  }): LedgerTransaction {
    const { destination, amount } = params;
    assertPositive(amount);
    destination.credit(amount);

    return new LedgerTransaction(
      {
        id: params.id,
        type: params.type,
        status: 'COMPLETED',
        amount,
        sourceWalletId: SYSTEM_WALLET_IDS.CASH_IN,
        destinationWalletId: destination.id,
        initiatedById: params.initiatedById,
        description: null,
        reversesId: null,
        reversedAt: null,
        createdAt: params.now,
      },
      [
        { walletId: SYSTEM_WALLET_IDS.CASH_IN, amount: -amount.cents, balanceAfter: null },
        { walletId: destination.id, amount: amount.cents, balanceAfter: destination.balance.cents },
      ],
    );
  }

  /** Transferência entre usuários. Lança InsufficientFundsError se o remetente não tiver saldo. */
  static transfer(params: {
    id: string;
    source: Wallet;
    destination: Wallet;
    amount: Money;
    initiatedById: string;
    description: string | null;
    now: Date;
  }): LedgerTransaction {
    const { source, destination, amount } = params;
    if (source.id === destination.id) throw new SelfTransferError();
    assertPositive(amount);

    source.debit(amount);
    destination.credit(amount);

    return new LedgerTransaction(
      {
        id: params.id,
        type: 'TRANSFER',
        status: 'COMPLETED',
        amount,
        sourceWalletId: source.id,
        destinationWalletId: destination.id,
        initiatedById: params.initiatedById,
        description: params.description,
        reversesId: null,
        reversedAt: null,
        createdAt: params.now,
      },
      [
        { walletId: source.id, amount: -amount.cents, balanceAfter: source.balance.cents },
        { walletId: destination.id, amount: amount.cents, balanceAfter: destination.balance.cents },
      ],
    );
  }

  static restore(props: LedgerTransactionProps): LedgerTransaction {
    return new LedgerTransaction(props, []);
  }

  get id(): string {
    return this.props.id;
  }

  get type(): TransactionType {
    return this.props.type;
  }

  get status(): TransactionStatus {
    return this.props.status;
  }

  get amount(): Money {
    return this.props.amount;
  }

  get sourceWalletId(): string {
    return this.props.sourceWalletId;
  }

  get destinationWalletId(): string {
    return this.props.destinationWalletId;
  }

  get initiatedById(): string {
    return this.props.initiatedById;
  }

  get description(): string | null {
    return this.props.description;
  }

  get reversesId(): string | null {
    return this.props.reversesId;
  }

  get reversedAt(): Date | null {
    return this.props.reversedAt;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  involves(walletId: string): boolean {
    return this.props.sourceWalletId === walletId || this.props.destinationWalletId === walletId;
  }

  reversalDeadline(windowDays: number): Date {
    return new Date(this.props.createdAt.getTime() + windowDays * DAY_MS);
  }

  /**
   * Regras de estorno que não dependem de saldo. O caso de uso chama antes de travar
   * as carteiras, para falhar cedo sem segurar locks.
   */
  assertReversibleBy(requesterId: string, now: Date, windowDays: number): void {
    if (this.props.type !== 'TRANSFER') throw new TransactionNotReversibleError();
    if (this.props.initiatedById !== requesterId) throw new ReversalForbiddenError();
    if (this.props.status === 'REVERSED') throw new TransactionAlreadyReversedError();

    const deadline = this.reversalDeadline(windowDays);
    if (now.getTime() > deadline.getTime()) throw new ReversalWindowExpiredError(deadline);
  }

  /**
   * Estorno como transação de compensação: o valor volta do destinatário para o
   * remetente numa nova transação, e esta é marcada como REVERSED. O ledger
   * continua append-only, e o histórico mostra a ida e a volta.
   */
  reverse(params: {
    id: string;
    requestedBy: string;
    originalSource: Wallet;
    originalDestination: Wallet;
    now: Date;
    windowDays: number;
  }): LedgerTransaction {
    const { originalSource, originalDestination, now } = params;
    this.assertReversibleBy(params.requestedBy, now, params.windowDays);
    if (
      originalSource.id !== this.props.sourceWalletId ||
      originalDestination.id !== this.props.destinationWalletId
    ) {
      throw new Error('As carteiras informadas não pertencem a esta transação');
    }

    const amount = this.props.amount;
    // Se o destinatário já gastou o dinheiro, o estorno é recusado: saldo nunca fica negativo.
    if (!originalDestination.canAfford(amount)) throw new ReversalInsufficientFundsError();

    originalDestination.debit(amount);
    originalSource.credit(amount);
    this.props = { ...this.props, status: 'REVERSED', reversedAt: now };

    return new LedgerTransaction(
      {
        id: params.id,
        type: 'REVERSAL',
        status: 'COMPLETED',
        amount,
        sourceWalletId: originalDestination.id,
        destinationWalletId: originalSource.id,
        initiatedById: params.requestedBy,
        description: null,
        reversesId: this.props.id,
        reversedAt: null,
        createdAt: now,
      },
      [
        {
          walletId: originalDestination.id,
          amount: -amount.cents,
          balanceAfter: originalDestination.balance.cents,
        },
        {
          walletId: originalSource.id,
          amount: amount.cents,
          balanceAfter: originalSource.balance.cents,
        },
      ],
    );
  }
}

function assertPositive(amount: Money): void {
  if (!amount.isPositive()) throw new InvalidAmountError();
}
