import { LedgerTransaction } from './ledger-transaction.js';
import { Money } from './money.js';
import { SYSTEM_WALLET_IDS } from './system-wallets.js';
import { Wallet } from './wallet.js';
import {
  InsufficientFundsError,
  ReversalForbiddenError,
  ReversalInsufficientFundsError,
  ReversalWindowExpiredError,
  SelfTransferError,
  TransactionAlreadyReversedError,
  TransactionNotReversibleError,
} from './wallet.errors.js';

const now = new Date('2026-12-01T12:00:00.000Z');
const money = (cents: number) => Money.fromCents(cents);
const wallet = (id: string, ownerId: string, cents: number) =>
  Wallet.restore({ id, ownerId, balance: money(cents) });
const sumOf = (transaction: LedgerTransaction) =>
  transaction.entries.reduce((total, entry) => total + entry.amount, 0n);

function transfer(amount = 3_000, senderBalance = 10_000) {
  const alice = wallet('wallet-a', 'alice', senderBalance);
  const bob = wallet('wallet-b', 'bob', 1_000);
  const transaction = LedgerTransaction.transfer({
    id: 'tx-1',
    source: alice,
    destination: bob,
    amount: money(amount),
    initiatedById: 'alice',
    description: 'Pizza',
    now,
  });
  return { alice, bob, transaction };
}

describe('LedgerTransaction', () => {
  describe('transferência', () => {
    it('debita o remetente, credita o destinatário e gera lançamentos que somam zero', () => {
      const { alice, bob, transaction } = transfer();

      expect(alice.balance.cents).toBe(7_000n);
      expect(bob.balance.cents).toBe(4_000n);
      expect(sumOf(transaction)).toBe(0n);
      expect(transaction.entries).toEqual([
        { walletId: 'wallet-a', amount: -3_000n, balanceAfter: 7_000n },
        { walletId: 'wallet-b', amount: 3_000n, balanceAfter: 4_000n },
      ]);
    });

    it('recusa sem saldo e não altera nenhuma carteira', () => {
      const alice = wallet('wallet-a', 'alice', 100);
      const bob = wallet('wallet-b', 'bob', 0);

      expect(() =>
        LedgerTransaction.transfer({
          id: 'tx',
          source: alice,
          destination: bob,
          amount: money(101),
          initiatedById: 'alice',
          description: null,
          now,
        }),
      ).toThrow(InsufficientFundsError);
      expect(alice.balance.cents).toBe(100n);
      expect(bob.balance.cents).toBe(0n);
    });

    it('permite gastar exatamente o saldo inteiro', () => {
      const { alice } = transfer(10_000, 10_000);
      expect(alice.balance.cents).toBe(0n);
    });

    it('recusa transferir para a própria carteira', () => {
      const alice = wallet('wallet-a', 'alice', 100);
      expect(() =>
        LedgerTransaction.transfer({
          id: 'tx',
          source: alice,
          destination: alice,
          amount: money(1),
          initiatedById: 'alice',
          description: null,
          now,
        }),
      ).toThrow(SelfTransferError);
    });
  });

  it('entrada de dinheiro tem a carteira CASH_IN como contrapartida', () => {
    const alice = wallet('wallet-a', 'alice', 0);
    const deposit = LedgerTransaction.cashIn({
      id: 'tx',
      type: 'DEPOSIT',
      destination: alice,
      amount: money(5_000),
      initiatedById: 'alice',
      now,
    });

    expect(alice.balance.cents).toBe(5_000n);
    expect(deposit.sourceWalletId).toBe(SYSTEM_WALLET_IDS.CASH_IN);
    expect(deposit.entries[0]).toEqual({
      walletId: SYSTEM_WALLET_IDS.CASH_IN,
      amount: -5_000n,
      balanceAfter: null,
    });
    expect(sumOf(deposit)).toBe(0n);
  });

  describe('estorno', () => {
    const reverse = (
      original: LedgerTransaction,
      alice: Wallet,
      bob: Wallet,
      overrides: Partial<{ requestedBy: string; at: Date }> = {},
    ) =>
      original.reverse({
        id: 'rev-1',
        requestedBy: overrides.requestedBy ?? 'alice',
        originalSource: alice,
        originalDestination: bob,
        now: overrides.at ?? now,
        windowDays: 7,
      });

    it('devolve o valor numa nova transação e marca a original como REVERSED', () => {
      const { alice, bob, transaction } = transfer();
      const reversal = reverse(transaction, alice, bob);

      expect(alice.balance.cents).toBe(10_000n);
      expect(bob.balance.cents).toBe(1_000n);
      expect(transaction.status).toBe('REVERSED');
      expect(transaction.reversedAt).toEqual(now);
      expect(reversal.type).toBe('REVERSAL');
      expect(reversal.reversesId).toBe('tx-1');
      expect(reversal.sourceWalletId).toBe('wallet-b');
      expect(reversal.destinationWalletId).toBe('wallet-a');
      expect(sumOf(reversal)).toBe(0n);
    });

    it('só o remetente pode pedir', () => {
      const { alice, bob, transaction } = transfer();
      expect(() => reverse(transaction, alice, bob, { requestedBy: 'bob' })).toThrow(ReversalForbiddenError);
    });

    it('só uma vez', () => {
      const { alice, bob, transaction } = transfer();
      reverse(transaction, alice, bob);
      expect(() => reverse(transaction, alice, bob)).toThrow(TransactionAlreadyReversedError);
    });

    it('só dentro da janela (o limite exato ainda vale)', () => {
      const deadline = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      const onTime = transfer();
      expect(() => reverse(onTime.transaction, onTime.alice, onTime.bob, { at: deadline })).not.toThrow();

      const late = transfer();
      expect(() =>
        reverse(late.transaction, late.alice, late.bob, { at: new Date(deadline.getTime() + 1) }),
      ).toThrow(ReversalWindowExpiredError);
    });

    it('é recusado se o destinatário já gastou o dinheiro, sem mexer em saldos', () => {
      const { alice, bob, transaction } = transfer(3_000);
      bob.debit(money(3_500)); // bob tinha 4.000 e gastou 3.500

      expect(() => reverse(transaction, alice, bob)).toThrow(ReversalInsufficientFundsError);
      expect(alice.balance.cents).toBe(7_000n);
      expect(bob.balance.cents).toBe(500n);
      expect(transaction.status).toBe('COMPLETED');
    });

    it('depósitos e bônus não são estornáveis', () => {
      const alice = wallet('wallet-a', 'alice', 0);
      const bonus = LedgerTransaction.cashIn({
        id: 'tx',
        type: 'SIGNUP_BONUS',
        destination: alice,
        amount: money(100),
        initiatedById: 'alice',
        now,
      });
      expect(() => bonus.assertReversibleBy('alice', now, 7)).toThrow(TransactionNotReversibleError);
    });
  });
});
