import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaUnitOfWork } from '../../../shared/infrastructure/database/prisma-unit-of-work.js';
import { StatementReader, type StatementLine } from '../application/ports.js';
import type { TransactionStatus, TransactionType } from '../domain/ledger-transaction.js';

interface StatementRow {
  entry_id: bigint;
  amount: bigint;
  balance_after: bigint;
  created_at: Date;
  transaction_id: string;
  type: TransactionType;
  status: TransactionStatus;
  description: string | null;
  reverses_id: string | null;
  reversed_at: Date | null;
  counterparty_owner_id: string | null;
}

/**
 * Consulta do extrato em SQL: lançamentos da carteira + transação + dono da carteira
 * do outro lado. Usa o índice (wallet_id, id DESC): cada página custa O(limit).
 */
@Injectable()
export class PrismaStatementReader extends StatementReader {
  constructor(private readonly uow: PrismaUnitOfWork) {
    super();
  }

  async read(walletId: string, page: { before: bigint | null; limit: number }): Promise<StatementLine[]> {
    const cursor = page.before === null ? Prisma.empty : Prisma.sql`AND e.id < ${page.before}`;

    const rows = await this.uow.client.$queryRaw<StatementRow[]>`
      SELECT e.id AS entry_id, e.amount, e.balance_after, e.created_at,
             t.id AS transaction_id, t.type::text AS type, t.status::text AS status,
             t.description, t.reverses_id, t.reversed_at,
             counterparty.owner_id AS counterparty_owner_id
      FROM ledger_entries e
      JOIN ledger_transactions t ON t.id = e.transaction_id
      JOIN wallets counterparty ON counterparty.id =
        CASE WHEN e.amount < 0 THEN t.destination_wallet_id ELSE t.source_wallet_id END
      WHERE e.wallet_id = ${walletId}::uuid ${cursor}
      ORDER BY e.id DESC
      LIMIT ${page.limit}`;

    return rows.map((row) => ({
      entryId: BigInt(row.entry_id),
      transactionId: row.transaction_id,
      type: row.type,
      status: row.status,
      amount: BigInt(row.amount),
      balanceAfter: BigInt(row.balance_after),
      description: row.description,
      counterpartyOwnerId: row.counterparty_owner_id,
      reversesId: row.reverses_id,
      reversedAt: row.reversed_at,
      createdAt: row.created_at,
    }));
  }
}
