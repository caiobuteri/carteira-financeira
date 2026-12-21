import {
  LedgerRepository,
  WalletHolderDirectory,
  WalletRepository,
  type WalletHolder,
} from '../../src/modules/wallet/application/ports.js';
import type { LedgerTransaction } from '../../src/modules/wallet/domain/ledger-transaction.js';
import { Money } from '../../src/modules/wallet/domain/money.js';
import { Wallet } from '../../src/modules/wallet/domain/wallet.js';

interface StoredWallet {
  id: string;
  ownerId: string;
  cents: bigint;
}

/**
 * Carteiras em memória. Como os casos de uso só persistem saldos no fim, uma exceção
 * no meio deixa o "banco" intocado, simulando o rollback.
 */
export class InMemoryWallets extends WalletRepository {
  readonly stored = new Map<string, StoredWallet>();
  /** Ordem em que cada chamada de lock travou as carteiras. */
  readonly lockOrders: string[][] = [];

  seed(id: string, ownerId: string, cents: number): void {
    this.stored.set(id, { id, ownerId, cents: BigInt(cents) });
  }

  balanceOf(id: string): bigint | undefined {
    return this.stored.get(id)?.cents;
  }

  async add(wallet: Wallet): Promise<void> {
    this.stored.set(wallet.id, { id: wallet.id, ownerId: wallet.ownerId, cents: wallet.balance.cents });
  }

  async findByOwner(ownerId: string): Promise<Wallet | null> {
    const found = [...this.stored.values()].find((wallet) => wallet.ownerId === ownerId);
    return found ? toWallet(found) : null;
  }

  async lockByOwners(ownerIds: readonly string[]): Promise<Wallet[]> {
    return this.lock((wallet) => ownerIds.includes(wallet.ownerId));
  }

  async lockByIds(walletIds: readonly string[]): Promise<Wallet[]> {
    return this.lock((wallet) => walletIds.includes(wallet.id));
  }

  async saveBalances(wallets: readonly Wallet[]): Promise<void> {
    for (const wallet of wallets) {
      const stored = this.stored.get(wallet.id);
      if (stored) stored.cents = wallet.balance.cents;
    }
  }

  async findOwners(walletIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return new Map(
      walletIds.flatMap((id) => {
        const stored = this.stored.get(id);
        return stored ? [[id, stored.ownerId] as const] : [];
      }),
    );
  }

  private lock(predicate: (wallet: StoredWallet) => boolean): Wallet[] {
    const locked = [...this.stored.values()].filter(predicate).sort((a, b) => a.id.localeCompare(b.id));
    this.lockOrders.push(locked.map((wallet) => wallet.id));
    return locked.map(toWallet);
  }
}

export class InMemoryLedger extends LedgerRepository {
  readonly transactions: LedgerTransaction[] = [];

  async add(transaction: LedgerTransaction): Promise<void> {
    this.transactions.push(transaction);
  }

  async findById(id: string): Promise<LedgerTransaction | null> {
    return this.transactions.find((transaction) => transaction.id === id) ?? null;
  }

  lockById(id: string): Promise<LedgerTransaction | null> {
    return this.findById(id);
  }

  async saveStatus(): Promise<void> {
    // O objeto em memória já carrega o novo status.
  }
}

export class InMemoryHolders extends WalletHolderDirectory {
  private readonly holders: (WalletHolder & { email: string })[] = [];

  seed(userId: string, name: string, email: string): void {
    this.holders.push({ userId, name, email });
  }

  async findByEmailOrCpf(key: string): Promise<WalletHolder | null> {
    return this.holders.find((holder) => holder.email === key) ?? null;
  }

  async findById(userId: string): Promise<WalletHolder | null> {
    return this.holders.find((holder) => holder.userId === userId) ?? null;
  }

  async findNames(userIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return new Map(
      this.holders
        .filter((holder) => userIds.includes(holder.userId))
        .map((holder) => [holder.userId, holder.name]),
    );
  }
}

function toWallet(stored: StoredWallet): Wallet {
  return Wallet.restore({ id: stored.id, ownerId: stored.ownerId, balance: Money.fromCents(stored.cents) });
}
