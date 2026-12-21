import { FakeUnitOfWork, FixedClock, InMemoryOutbox } from '../../../../../test/support/fakes.js';
import {
  InMemoryHolders,
  InMemoryLedger,
  InMemoryWallets,
} from '../../../../../test/support/in-memory-wallet.js';
import { testConfig } from '../../../../../test/support/test-config.js';
import { WALLET_EVENTS } from '../../contracts/wallet-events.js';
import { ReversalInsufficientFundsError, TransactionNotFoundError } from '../../domain/wallet.errors.js';
import { TransactionLimits } from '../transaction-limits.js';
import { ReverseTransferUseCase } from './reverse-transfer.use-case.js';
import { TransferUseCase } from './transfer.use-case.js';

async function setup() {
  const uow = new FakeUnitOfWork();
  const clock = new FixedClock();
  const config = testConfig();
  const wallets = new InMemoryWallets();
  const ledger = new InMemoryLedger();
  const holders = new InMemoryHolders();
  const outbox = new InMemoryOutbox();

  wallets.seed('wallet-alice', 'alice', 10_000);
  wallets.seed('wallet-bob', 'bob', 0);
  wallets.seed('wallet-carol', 'carol', 0);
  holders.seed('alice', 'Alice', 'alice@example.com');
  holders.seed('bob', 'Bob', 'bob@example.com');
  holders.seed('carol', 'Carol', 'carol@example.com');

  const transfer = new TransferUseCase(
    uow,
    wallets,
    ledger,
    holders,
    outbox,
    new TransactionLimits(config),
    clock,
  );
  const reverse = new ReverseTransferUseCase(uow, wallets, ledger, holders, outbox, clock, config);
  const sent = await transfer.execute({
    senderId: 'alice',
    recipientKey: 'bob@example.com',
    amountCents: 4_000,
  });

  return { wallets, ledger, outbox, transfer, reverse, transactionId: sent.transaction.id };
}

describe('ReverseTransferUseCase', () => {
  it('devolve o dinheiro ao remetente e publica o evento de estorno', async () => {
    const { wallets, ledger, outbox, reverse, transactionId } = await setup();

    const result = await reverse.execute({ requesterId: 'alice', transactionId });

    expect(result.balance.cents).toBe(10_000n);
    expect(wallets.balanceOf('wallet-bob')).toBe(0n);
    expect(ledger.transactions.map((transaction) => [transaction.type, transaction.status])).toEqual([
      ['TRANSFER', 'REVERSED'],
      ['REVERSAL', 'COMPLETED'],
    ]);
    expect(outbox.messages.at(-1)).toMatchObject({
      eventType: WALLET_EVENTS.TRANSFER_REVERSED,
      payload: { originalTransactionId: transactionId, amountCents: 4_000 },
    });
  });

  it('para quem não participa, a transação "não existe" (404, não 403)', async () => {
    const { reverse, transactionId } = await setup();

    await expect(reverse.execute({ requesterId: 'carol', transactionId })).rejects.toThrow(
      TransactionNotFoundError,
    );
  });

  it('é recusado se o destinatário já repassou o dinheiro', async () => {
    const { wallets, transfer, reverse, transactionId } = await setup();
    await transfer.execute({ senderId: 'bob', recipientKey: 'carol@example.com', amountCents: 3_000 });

    await expect(reverse.execute({ requesterId: 'alice', transactionId })).rejects.toThrow(
      ReversalInsufficientFundsError,
    );
    expect(wallets.balanceOf('wallet-alice')).toBe(6_000n);
    expect(wallets.balanceOf('wallet-bob')).toBe(1_000n);
  });
});
