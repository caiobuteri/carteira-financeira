import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../../../config/app-config.js';
import { Clock } from '../../../../shared/application/clock.js';
import { Outbox } from '../../../../shared/application/outbox.js';
import { UnitOfWork } from '../../../../shared/application/unit-of-work.js';
import { newId } from '../../../../shared/domain/id.js';
import { WALLET_EVENTS, type TransferReversedPayload } from '../../contracts/wallet-events.js';
import { TransactionNotFoundError, WalletNotFoundError } from '../../domain/wallet.errors.js';
import { LedgerRepository, WalletHolderDirectory, WalletRepository } from '../ports.js';
import { viewOf, type MoneyMovementResult } from '../transaction-view.js';

export interface ReverseTransferInput {
  readonly requesterId: string;
  readonly transactionId: string;
}

/**
 * Estorno a pedido do remetente, dentro da janela configurada (REVERSAL_WINDOW_DAYS)
 * e uma única vez. Se o destinatário não tiver mais o saldo, o estorno é recusado.
 */
@Injectable()
export class ReverseTransferUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly wallets: WalletRepository,
    private readonly ledger: LedgerRepository,
    private readonly holders: WalletHolderDirectory,
    private readonly outbox: Outbox,
    private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  execute(input: ReverseTransferInput): Promise<MoneyMovementResult> {
    return this.uow.run(async () => {
      const requesterWallet = await this.wallets.findByOwner(input.requesterId);
      // O lock na transação original serializa pedidos de estorno simultâneos: o segundo
      // enxerga o status REVERSED. (O UNIQUE em reverses_id é a rede de segurança no banco.)
      const original = await this.ledger.lockById(input.transactionId);

      // Quem não participa da transação recebe 404, como se ela não existisse.
      if (!requesterWallet || !original || !original.involves(requesterWallet.id)) {
        throw new TransactionNotFoundError();
      }

      const now = this.clock.now();
      const windowDays = this.config.wallet.reversalWindowDays;
      // Regras que não dependem de saldo, antes de travar as carteiras.
      original.assertReversibleBy(input.requesterId, now, windowDays);

      const locked = await this.wallets.lockByIds([original.sourceWalletId, original.destinationWalletId]);
      const source = locked.find((wallet) => wallet.id === original.sourceWalletId);
      const destination = locked.find((wallet) => wallet.id === original.destinationWalletId);
      if (!source || !destination) throw new WalletNotFoundError();

      const reversal = original.reverse({
        id: newId(),
        requestedBy: input.requesterId,
        originalSource: source,
        originalDestination: destination,
        now,
        windowDays,
      });

      await this.ledger.saveStatus(original);
      await this.ledger.add(reversal);
      await this.wallets.saveBalances([source, destination]);

      const names = await this.holders.findNames([source.ownerId, destination.ownerId]);
      const senderName = names.get(source.ownerId) ?? '';
      const recipientName = names.get(destination.ownerId) ?? '';

      await this.outbox.add({
        eventType: WALLET_EVENTS.TRANSFER_REVERSED,
        aggregateType: 'ledger_transaction',
        aggregateId: reversal.id,
        payload: {
          reversalId: reversal.id,
          originalTransactionId: original.id,
          amountCents: reversal.amount.toNumber(),
          sender: { userId: source.ownerId, name: senderName },
          recipient: { userId: destination.ownerId, name: recipientName },
        } satisfies TransferReversedPayload,
      });

      return { transaction: viewOf(reversal, source.id, recipientName), balance: source.balance };
    });
  }
}
