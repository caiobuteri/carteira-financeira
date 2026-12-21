import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaUnitOfWork } from '../../../shared/infrastructure/database/prisma-unit-of-work.js';
import { WalletRepository } from '../application/ports.js';
import { Money } from '../domain/money.js';
import { Wallet } from '../domain/wallet.js';

interface LockedWalletRow {
  id: string;
  owner_id: string;
  balance: bigint;
}

@Injectable()
export class PrismaWalletRepository extends WalletRepository {
  constructor(private readonly uow: PrismaUnitOfWork) {
    super();
  }

  async add(wallet: Wallet): Promise<void> {
    await this.uow.client.wallet.create({
      data: { id: wallet.id, type: 'USER', ownerId: wallet.ownerId, balance: wallet.balance.cents },
    });
  }

  async findByOwner(ownerId: string): Promise<Wallet | null> {
    const row = await this.uow.client.wallet.findUnique({ where: { ownerId } });
    if (!row?.ownerId || row.balance === null) return null;
    return Wallet.restore({ id: row.id, ownerId: row.ownerId, balance: Money.fromCents(row.balance) });
  }

  lockByOwners(ownerIds: readonly string[]): Promise<Wallet[]> {
    return this.lock(Prisma.sql`owner_id IN (${uuidList(ownerIds)})`);
  }

  lockByIds(walletIds: readonly string[]): Promise<Wallet[]> {
    return this.lock(Prisma.sql`id IN (${uuidList(walletIds)})`);
  }

  async saveBalances(wallets: readonly Wallet[]): Promise<void> {
    for (const wallet of wallets) {
      await this.uow.client.wallet.update({
        where: { id: wallet.id },
        data: { balance: wallet.balance.cents },
      });
    }
  }

  async findOwners(walletIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const rows = await this.uow.client.wallet.findMany({
      where: { id: { in: [...walletIds] }, type: 'USER' },
      select: { id: true, ownerId: true },
    });
    return new Map(rows.flatMap((row) => (row.ownerId ? [[row.id, row.ownerId] as const] : [])));
  }

  /**
   * ORDER BY id + FOR UPDATE: o PostgreSQL ordena antes de travar (o nó LockRows
   * fica acima do Sort no plano), então os locks são adquiridos sempre na mesma
   * ordem, seja qual for a ordem em que o chamador pediu as carteiras.
   */
  private async lock(condition: Prisma.Sql): Promise<Wallet[]> {
    const rows = await this.uow.transactionClient.$queryRaw<LockedWalletRow[]>`
      SELECT id, owner_id, balance
      FROM wallets
      WHERE type = 'USER' AND ${condition}
      ORDER BY id
      FOR UPDATE`;

    return rows.map((row) =>
      Wallet.restore({ id: row.id, ownerId: row.owner_id, balance: Money.fromCents(BigInt(row.balance)) }),
    );
  }
}

function uuidList(ids: readonly string[]): Prisma.Sql {
  if (ids.length === 0) throw new Error('Lista de ids vazia');
  return Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));
}
