import { Injectable } from '@nestjs/common';
import type { TransactionStatus, TransactionType } from '../../domain/ledger-transaction.js';
import { Money } from '../../domain/money.js';
import { TransactionNotFoundError, WalletNotFoundError } from '../../domain/wallet.errors.js';
import { LedgerRepository, StatementReader, WalletHolderDirectory, WalletRepository } from '../ports.js';
import { decodeCursor, encodeCursor } from '../statement-cursor.js';
import { viewOf, type TransactionView } from '../transaction-view.js';

export interface WalletSummary {
  readonly walletId: string;
  readonly balance: Money;
}

export interface StatementItem {
  readonly entryId: string;
  readonly transactionId: string;
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly direction: 'credit' | 'debit';
  readonly amount: Money;
  readonly balanceAfter: Money;
  readonly description: string | null;
  readonly counterparty: { readonly name: string } | null;
  readonly reversesId: string | null;
  readonly reversedAt: Date | null;
  readonly createdAt: Date;
}

export interface StatementPage {
  readonly items: readonly StatementItem[];
  readonly nextCursor: string | null;
}

@Injectable()
export class GetWalletUseCase {
  constructor(private readonly wallets: WalletRepository) {}

  async execute(userId: string): Promise<WalletSummary> {
    const wallet = await this.wallets.findByOwner(userId);
    if (!wallet) throw new WalletNotFoundError();
    return { walletId: wallet.id, balance: wallet.balance };
  }
}

/** Extrato paginado por cursor (keyset): custo constante por página, ao contrário de OFFSET. */
@Injectable()
export class GetStatementUseCase {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly statement: StatementReader,
    private readonly holders: WalletHolderDirectory,
  ) {}

  async execute(input: { userId: string; cursor?: string; limit: number }): Promise<StatementPage> {
    const wallet = await this.wallets.findByOwner(input.userId);
    if (!wallet) throw new WalletNotFoundError();

    const before = input.cursor === undefined ? null : decodeCursor(input.cursor);
    // Pede um item a mais só para saber se existe próxima página.
    const lines = await this.statement.read(wallet.id, { before, limit: input.limit + 1 });
    const page = lines.slice(0, input.limit);
    const last = page.at(-1);

    const counterpartyIds = [
      ...new Set(page.flatMap((line) => (line.counterpartyOwnerId ? [line.counterpartyOwnerId] : []))),
    ];
    const names = await this.holders.findNames(counterpartyIds);

    return {
      items: page.map((line) => ({
        entryId: line.entryId.toString(),
        transactionId: line.transactionId,
        type: line.type,
        status: line.status,
        direction: line.amount < 0n ? 'debit' : 'credit',
        amount: Money.fromCents(line.amount < 0n ? -line.amount : line.amount),
        balanceAfter: Money.fromCents(line.balanceAfter),
        description: line.description,
        counterparty: line.counterpartyOwnerId
          ? { name: names.get(line.counterpartyOwnerId) ?? 'Usuário' }
          : null,
        reversesId: line.reversesId,
        reversedAt: line.reversedAt,
        createdAt: line.createdAt,
      })),
      nextCursor: lines.length > input.limit && last ? encodeCursor(last.entryId) : null,
    };
  }
}

@Injectable()
export class GetTransactionUseCase {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly ledger: LedgerRepository,
    private readonly holders: WalletHolderDirectory,
  ) {}

  async execute(input: { userId: string; transactionId: string }): Promise<TransactionView> {
    const [wallet, transaction] = await Promise.all([
      this.wallets.findByOwner(input.userId),
      this.ledger.findById(input.transactionId),
    ]);
    if (!wallet || !transaction || !transaction.involves(wallet.id)) {
      throw new TransactionNotFoundError();
    }

    const otherWalletId =
      transaction.sourceWalletId === wallet.id ? transaction.destinationWalletId : transaction.sourceWalletId;
    const otherOwnerId = (await this.wallets.findOwners([otherWalletId])).get(otherWalletId);
    const counterpartyName = otherOwnerId
      ? ((await this.holders.findNames([otherOwnerId])).get(otherOwnerId) ?? null)
      : null;

    return viewOf(transaction, wallet.id, counterpartyName);
  }
}
