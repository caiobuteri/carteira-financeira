import { Injectable } from '@nestjs/common';
import type { LedgerTransaction as LedgerTransactionRow } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../shared/infrastructure/database/prisma-errors.js';
import { PrismaUnitOfWork } from '../../../shared/infrastructure/database/prisma-unit-of-work.js';
import { LedgerRepository } from '../application/ports.js';
import {
  LedgerTransaction,
  type TransactionStatus,
  type TransactionType,
} from '../domain/ledger-transaction.js';
import { Money } from '../domain/money.js';
import { TransactionAlreadyReversedError } from '../domain/wallet.errors.js';

interface LockedTransactionRow {
  id: string;
  type: TransactionType;
  status: TransactionStatus;
  amount: bigint;
  source_wallet_id: string;
  destination_wallet_id: string;
  initiated_by_id: string;
  description: string | null;
  reverses_id: string | null;
  reversed_at: Date | null;
  created_at: Date;
}

@Injectable()
export class PrismaLedgerRepository extends LedgerRepository {
  constructor(private readonly uow: PrismaUnitOfWork) {
    super();
  }

  async add(transaction: LedgerTransaction): Promise<void> {
    try {
      await this.uow.client.ledgerTransaction.create({
        data: {
          id: transaction.id,
          type: transaction.type,
          status: transaction.status,
          amount: transaction.amount.cents,
          sourceWalletId: transaction.sourceWalletId,
          destinationWalletId: transaction.destinationWalletId,
          initiatedById: transaction.initiatedById,
          description: transaction.description,
          reversesId: transaction.reversesId,
          createdAt: transaction.createdAt,
          entries: {
            createMany: {
              data: transaction.entries.map((entry) => ({
                walletId: entry.walletId,
                amount: entry.amount,
                balanceAfter: entry.balanceAfter,
                createdAt: transaction.createdAt,
              })),
            },
          },
        },
      });
    } catch (error) {
      // Rede de segurança: o UNIQUE em reverses_id impede um segundo estorno da mesma transação.
      if (isUniqueViolation(error, 'ledger_transactions_reverses_id_key')) {
        throw new TransactionAlreadyReversedError();
      }
      throw error;
    }
  }

  async findById(id: string): Promise<LedgerTransaction | null> {
    const row = await this.uow.client.ledgerTransaction.findUnique({ where: { id } });
    return row && fromPrismaRow(row);
  }

  async lockById(id: string): Promise<LedgerTransaction | null> {
    const [row] = await this.uow.transactionClient.$queryRaw<LockedTransactionRow[]>`
      SELECT id, type::text AS type, status::text AS status, amount, source_wallet_id,
             destination_wallet_id, initiated_by_id, description, reverses_id, reversed_at, created_at
      FROM ledger_transactions
      WHERE id = ${id}::uuid
      FOR UPDATE`;
    if (!row) return null;

    return LedgerTransaction.restore({
      id: row.id,
      type: row.type,
      status: row.status,
      amount: Money.fromCents(BigInt(row.amount)),
      sourceWalletId: row.source_wallet_id,
      destinationWalletId: row.destination_wallet_id,
      initiatedById: row.initiated_by_id,
      description: row.description,
      reversesId: row.reverses_id,
      reversedAt: row.reversed_at,
      createdAt: row.created_at,
    });
  }

  async saveStatus(transaction: LedgerTransaction): Promise<void> {
    await this.uow.client.ledgerTransaction.update({
      where: { id: transaction.id },
      data: { status: transaction.status, reversedAt: transaction.reversedAt },
    });
  }
}

function fromPrismaRow(row: LedgerTransactionRow): LedgerTransaction {
  return LedgerTransaction.restore({
    id: row.id,
    type: row.type,
    status: row.status,
    amount: Money.fromCents(row.amount),
    sourceWalletId: row.sourceWalletId,
    destinationWalletId: row.destinationWalletId,
    initiatedById: row.initiatedById,
    description: row.description,
    reversesId: row.reversesId,
    reversedAt: row.reversedAt,
    createdAt: row.createdAt,
  });
}
