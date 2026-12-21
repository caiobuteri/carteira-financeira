import type { LedgerTransaction, TransactionStatus, TransactionType } from '../domain/ledger-transaction.js';
import type { Wallet } from '../domain/wallet.js';

export abstract class WalletRepository {
  abstract add(wallet: Wallet): Promise<void>;
  /** Leitura sem lock, para consultas. */
  abstract findByOwner(ownerId: string): Promise<Wallet | null>;
  /**
   * SELECT ... FOR UPDATE, sempre em ordem crescente de id da carteira. Duas
   * transferências opostas (A→B e B→A) pedem os locks na mesma ordem, então uma
   * espera a outra em vez de entrarem em deadlock.
   */
  abstract lockByOwners(ownerIds: readonly string[]): Promise<Wallet[]>;
  /** Mesmo contrato de lockByOwners, a partir dos ids das carteiras. */
  abstract lockByIds(walletIds: readonly string[]): Promise<Wallet[]>;
  abstract saveBalances(wallets: readonly Wallet[]): Promise<void>;
  /** Dono de cada carteira de usuário (carteiras de sistema não aparecem no mapa). */
  abstract findOwners(walletIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

export abstract class LedgerRepository {
  /** Grava a transação e seus lançamentos. */
  abstract add(transaction: LedgerTransaction): Promise<void>;
  abstract findById(id: string): Promise<LedgerTransaction | null>;
  /** Trava a transação (FOR UPDATE): pedidos de estorno simultâneos são serializados. */
  abstract lockById(id: string): Promise<LedgerTransaction | null>;
  /** Persiste a mudança de status (COMPLETED → REVERSED), única alteração permitida. */
  abstract saveStatus(transaction: LedgerTransaction): Promise<void>;
}

export interface WalletHolder {
  readonly userId: string;
  readonly name: string;
}

/**
 * O que a carteira precisa saber sobre usuários, na linguagem da carteira. O
 * adaptador conversa com o módulo de identidade; a carteira não depende dele.
 */
export abstract class WalletHolderDirectory {
  abstract findByEmailOrCpf(key: string): Promise<WalletHolder | null>;
  abstract findById(userId: string): Promise<WalletHolder | null>;
  abstract findNames(userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

export interface StatementLine {
  readonly entryId: bigint;
  readonly transactionId: string;
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  /** Valor com sinal, do ponto de vista da carteira consultada. */
  readonly amount: bigint;
  readonly balanceAfter: bigint;
  readonly description: string | null;
  /** Dono da carteira do outro lado; null quando a contrapartida é uma carteira de sistema. */
  readonly counterpartyOwnerId: string | null;
  readonly reversesId: string | null;
  readonly reversedAt: Date | null;
  readonly createdAt: Date;
}

/** Lado de leitura do extrato (consulta otimizada, sem passar pelo modelo de domínio). */
export abstract class StatementReader {
  /** Lançamentos mais recentes primeiro; `before` é o cursor (id do último lançamento visto). */
  abstract read(walletId: string, page: { before: bigint | null; limit: number }): Promise<StatementLine[]>;
}
