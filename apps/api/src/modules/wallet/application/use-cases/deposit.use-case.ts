import { Injectable } from '@nestjs/common';
import { Clock } from '../../../../shared/application/clock.js';
import { Outbox } from '../../../../shared/application/outbox.js';
import { UnitOfWork } from '../../../../shared/application/unit-of-work.js';
import { newId } from '../../../../shared/domain/id.js';
import { WALLET_EVENTS, type DepositCompletedPayload } from '../../contracts/wallet-events.js';
import { LedgerTransaction } from '../../domain/ledger-transaction.js';
import { WalletNotFoundError } from '../../domain/wallet.errors.js';
import { LedgerRepository, WalletRepository } from '../ports.js';
import { TransactionLimits } from '../transaction-limits.js';
import { viewOf, type MoneyMovementResult } from '../transaction-view.js';

export interface DepositInput {
  readonly userId: string;
  readonly amountCents: number;
}

/** Depósito simulado: num produto real, viria de um webhook confirmado (Pix, boleto). */
@Injectable()
export class DepositUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly wallets: WalletRepository,
    private readonly ledger: LedgerRepository,
    private readonly outbox: Outbox,
    private readonly limits: TransactionLimits,
    private readonly clock: Clock,
  ) {}

  async execute(input: DepositInput): Promise<MoneyMovementResult> {
    const amount = this.limits.depositAmount(input.amountCents);

    return this.uow.run(async () => {
      const [wallet] = await this.wallets.lockByOwners([input.userId]);
      if (!wallet) throw new WalletNotFoundError();

      const transaction = LedgerTransaction.cashIn({
        id: newId(),
        type: 'DEPOSIT',
        destination: wallet,
        amount,
        initiatedById: input.userId,
        now: this.clock.now(),
      });

      await this.ledger.add(transaction);
      await this.wallets.saveBalances([wallet]);
      await this.outbox.add({
        eventType: WALLET_EVENTS.DEPOSIT_COMPLETED,
        aggregateType: 'ledger_transaction',
        aggregateId: transaction.id,
        payload: {
          transactionId: transaction.id,
          userId: input.userId,
          amountCents: amount.toNumber(),
        } satisfies DepositCompletedPayload,
      });

      return { transaction: viewOf(transaction, wallet.id, null), balance: wallet.balance };
    });
  }
}
