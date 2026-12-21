import { Injectable } from '@nestjs/common';
import { Clock } from '../../../../shared/application/clock.js';
import { Outbox } from '../../../../shared/application/outbox.js';
import { UnitOfWork } from '../../../../shared/application/unit-of-work.js';
import { newId } from '../../../../shared/domain/id.js';
import { WALLET_EVENTS, type TransferCompletedPayload } from '../../contracts/wallet-events.js';
import { LedgerTransaction } from '../../domain/ledger-transaction.js';
import {
  RecipientNotFoundError,
  SelfTransferError,
  WalletNotFoundError,
} from '../../domain/wallet.errors.js';
import { LedgerRepository, WalletHolderDirectory, WalletRepository } from '../ports.js';
import { TransactionLimits } from '../transaction-limits.js';
import { viewOf, type MoneyMovementResult } from '../transaction-view.js';

export interface TransferInput {
  /** Sempre o usuário autenticado (vem do token, nunca do corpo da requisição). */
  readonly senderId: string;
  /** E-mail ou CPF do destinatário. */
  readonly recipientKey: string;
  readonly amountCents: number;
  readonly description?: string | null;
}

@Injectable()
export class TransferUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly wallets: WalletRepository,
    private readonly ledger: LedgerRepository,
    private readonly holders: WalletHolderDirectory,
    private readonly outbox: Outbox,
    private readonly limits: TransactionLimits,
    private readonly clock: Clock,
  ) {}

  async execute(input: TransferInput): Promise<MoneyMovementResult> {
    const amount = this.limits.transferAmount(input.amountCents);

    // Leituras antes da transação: não seguram locks nem uma conexão com transação aberta.
    const [sender, recipient] = await Promise.all([
      this.holders.findById(input.senderId),
      this.holders.findByEmailOrCpf(input.recipientKey),
    ]);
    if (!recipient) throw new RecipientNotFoundError();
    if (!sender) throw new WalletNotFoundError();
    if (recipient.userId === sender.userId) throw new SelfTransferError();

    // Tudo daqui em diante é atômico: qualquer falha desfaz débito, crédito, lançamentos e evento.
    return this.uow.run(async () => {
      const locked = await this.wallets.lockByOwners([sender.userId, recipient.userId]);
      const source = locked.find((wallet) => wallet.ownerId === sender.userId);
      const destination = locked.find((wallet) => wallet.ownerId === recipient.userId);
      if (!source || !destination) throw new WalletNotFoundError();

      // O saldo é verificado aqui, já com a linha travada: duas transferências
      // simultâneas do mesmo remetente não conseguem gastar o mesmo dinheiro.
      const transaction = LedgerTransaction.transfer({
        id: newId(),
        source,
        destination,
        amount,
        initiatedById: sender.userId,
        description: input.description ?? null,
        now: this.clock.now(),
      });

      await this.ledger.add(transaction);
      await this.wallets.saveBalances([source, destination]);
      await this.outbox.add({
        eventType: WALLET_EVENTS.TRANSFER_COMPLETED,
        aggregateType: 'ledger_transaction',
        aggregateId: transaction.id,
        payload: {
          transactionId: transaction.id,
          amountCents: amount.toNumber(),
          description: transaction.description,
          sender: { userId: sender.userId, name: sender.name },
          recipient: { userId: recipient.userId, name: recipient.name },
        } satisfies TransferCompletedPayload,
      });

      return { transaction: viewOf(transaction, source.id, recipient.name), balance: source.balance };
    });
  }
}
