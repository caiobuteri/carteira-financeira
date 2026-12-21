import { expect } from 'vitest';
import type { PrismaService } from '../../src/shared/infrastructure/database/prisma.service.js';

export async function balanceOf(prisma: PrismaService, userId: string): Promise<bigint> {
  const wallet = await prisma.wallet.findUniqueOrThrow({ where: { ownerId: userId } });
  return wallet.balance ?? 0n;
}

/**
 * Invariantes do ledger em partida dobrada, conferidas direto no banco:
 * - o saldo materializado de cada carteira é igual à soma dos seus lançamentos;
 * - cada operação soma zero (o que sai de uma carteira entra em outra);
 * - o sistema como um todo soma zero (dinheiro não é criado nem destruído: a carteira
 *   de sistema fica negativa exatamente no valor que entrou por depósitos e bônus);
 * - nenhuma carteira de usuário fica negativa.
 */
export async function expectLedgerConsistent(prisma: PrismaService): Promise<void> {
  const drifted = await prisma.$queryRaw<{ id: string }[]>`
    SELECT w.id
    FROM wallets w
    LEFT JOIN ledger_entries e ON e.wallet_id = w.id
    WHERE w.type = 'USER'
    GROUP BY w.id, w.balance
    HAVING w.balance <> COALESCE(SUM(e.amount), 0)`;
  expect(drifted, 'saldo materializado diferente da soma dos lançamentos').toEqual([]);

  const unbalanced = await prisma.$queryRaw<{ transaction_id: string }[]>`
    SELECT transaction_id FROM ledger_entries
    GROUP BY transaction_id
    HAVING SUM(amount) <> 0`;
  expect(unbalanced, 'operação cujos lançamentos não somam zero').toEqual([]);

  const [total] = await prisma.$queryRaw<{ sum: bigint }[]>`
    SELECT COALESCE(SUM(amount), 0)::bigint AS sum FROM ledger_entries`;
  expect(total?.sum, 'soma global dos lançamentos').toBe(0n);

  expect(await prisma.wallet.count({ where: { type: 'USER', balance: { lt: 0 } } })).toBe(0);
}
