import { FakeUnitOfWork, FixedClock, InMemoryOutbox } from '../../../../../test/support/fakes.js';
import {
  InMemoryHolders,
  InMemoryLedger,
  InMemoryWallets,
} from '../../../../../test/support/in-memory-wallet.js';
import { testConfig } from '../../../../../test/support/test-config.js';
import { WALLET_EVENTS } from '../../contracts/wallet-events.js';
import {
  AmountLimitExceededError,
  InsufficientFundsError,
  RecipientNotFoundError,
  SelfTransferError,
} from '../../domain/wallet.errors.js';
import { TransactionLimits } from '../transaction-limits.js';
import { TransferUseCase } from './transfer.use-case.js';

function setup() {
  const uow = new FakeUnitOfWork();
  const wallets = new InMemoryWallets();
  const ledger = new InMemoryLedger();
  const holders = new InMemoryHolders();
  const outbox = new InMemoryOutbox();
  const limits = new TransactionLimits(testConfig({ TRANSFER_MAX_CENTS: '100000' }));
  const useCase = new TransferUseCase(uow, wallets, ledger, holders, outbox, limits, new FixedClock());

  // Ids escolhidos para que a ordem de lock (por id) seja o inverso da ordem remetente → destinatário.
  wallets.seed('wallet-z-alice', 'alice', 10_000);
  wallets.seed('wallet-a-bob', 'bob', 500);
  holders.seed('alice', 'Alice', 'alice@example.com');
  holders.seed('bob', 'Bob', 'bob@example.com');

  return { uow, wallets, ledger, outbox, useCase };
}

describe('TransferUseCase', () => {
  it('move o saldo, grava o ledger e o evento na mesma unidade de trabalho', async () => {
    const { uow, wallets, ledger, outbox, useCase } = setup();

    const result = await useCase.execute({
      senderId: 'alice',
      recipientKey: 'bob@example.com',
      amountCents: 2_500,
      description: 'Pizza',
    });

    expect(result.balance.cents).toBe(7_500n);
    expect(result.transaction).toMatchObject({
      type: 'TRANSFER',
      direction: 'debit',
      counterparty: { name: 'Bob' },
    });
    expect(wallets.balanceOf('wallet-z-alice')).toBe(7_500n);
    expect(wallets.balanceOf('wallet-a-bob')).toBe(3_000n);
    expect(ledger.transactions).toHaveLength(1);
    expect(outbox.messages).toEqual([
      expect.objectContaining({
        eventType: WALLET_EVENTS.TRANSFER_COMPLETED,
        payload: expect.objectContaining({
          amountCents: 2_500,
          sender: { userId: 'alice', name: 'Alice' },
          recipient: { userId: 'bob', name: 'Bob' },
        }),
      }),
    ]);
    expect(uow.commits).toBe(1);
  });

  it('trava as carteiras em ordem de id, não na ordem remetente → destinatário', async () => {
    const { wallets, useCase } = setup();

    await useCase.execute({ senderId: 'alice', recipientKey: 'bob@example.com', amountCents: 100 });

    expect(wallets.lockOrders).toEqual([['wallet-a-bob', 'wallet-z-alice']]);
  });

  it('sem saldo: nada é gravado (nem ledger, nem evento, nem saldo)', async () => {
    const { uow, wallets, ledger, outbox, useCase } = setup();

    await expect(
      useCase.execute({ senderId: 'alice', recipientKey: 'bob@example.com', amountCents: 10_001 }),
    ).rejects.toThrow(InsufficientFundsError);

    expect(wallets.balanceOf('wallet-z-alice')).toBe(10_000n);
    expect(wallets.balanceOf('wallet-a-bob')).toBe(500n);
    expect(ledger.transactions).toHaveLength(0);
    expect(outbox.messages).toHaveLength(0);
    expect(uow.rollbacks).toBe(1);
  });

  it('valida destinatário e limites antes de abrir a transação', async () => {
    const { uow, useCase } = setup();

    await expect(
      useCase.execute({ senderId: 'alice', recipientKey: 'ninguem@example.com', amountCents: 100 }),
    ).rejects.toThrow(RecipientNotFoundError);
    await expect(
      useCase.execute({ senderId: 'alice', recipientKey: 'alice@example.com', amountCents: 100 }),
    ).rejects.toThrow(SelfTransferError);
    await expect(
      useCase.execute({ senderId: 'alice', recipientKey: 'bob@example.com', amountCents: 100_001 }),
    ).rejects.toThrow(AmountLimitExceededError);

    expect(uow.commits + uow.rollbacks).toBe(0);
  });
});
