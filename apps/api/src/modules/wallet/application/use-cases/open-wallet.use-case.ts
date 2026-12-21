import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../../../config/app-config.js';
import { Clock } from '../../../../shared/application/clock.js';
import { Outbox } from '../../../../shared/application/outbox.js';
import { UnitOfWork } from '../../../../shared/application/unit-of-work.js';
import { newId } from '../../../../shared/domain/id.js';
import { WALLET_EVENTS, type SignupBonusCreditedPayload } from '../../contracts/wallet-events.js';
import { LedgerTransaction } from '../../domain/ledger-transaction.js';
import { Money } from '../../domain/money.js';
import { Wallet } from '../../domain/wallet.js';
import { LedgerRepository, WalletRepository } from '../ports.js';

export interface OpenedWallet {
  readonly walletId: string;
  readonly balance: Money;
}

/**
 * Abre a carteira de um usuário recém-cadastrado e credita o bônus de boas-vindas.
 * O onboarding chama este caso de uso dentro da transação do cadastro.
 */
@Injectable()
export class OpenWalletUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly wallets: WalletRepository,
    private readonly ledger: LedgerRepository,
    private readonly outbox: Outbox,
    private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  execute(ownerId: string): Promise<OpenedWallet> {
    return this.uow.run(async () => {
      const wallet = Wallet.open({ id: newId(), ownerId });
      const bonus = Money.fromCents(this.config.wallet.signupBonusCents);
      const transaction = bonus.isPositive()
        ? LedgerTransaction.cashIn({
            id: newId(),
            type: 'SIGNUP_BONUS',
            destination: wallet,
            amount: bonus,
            initiatedById: ownerId,
            now: this.clock.now(),
          })
        : null;

      // A carteira precisa existir antes dos lançamentos (FK) e já nasce com o saldo final.
      await this.wallets.add(wallet);
      if (transaction) {
        await this.ledger.add(transaction);
        await this.outbox.add({
          eventType: WALLET_EVENTS.SIGNUP_BONUS_CREDITED,
          aggregateType: 'ledger_transaction',
          aggregateId: transaction.id,
          payload: {
            transactionId: transaction.id,
            userId: ownerId,
            amountCents: bonus.toNumber(),
          } satisfies SignupBonusCreditedPayload,
        });
      }

      return { walletId: wallet.id, balance: wallet.balance };
    });
  }
}
