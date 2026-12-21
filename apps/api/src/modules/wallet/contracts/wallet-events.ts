/**
 * Contrato público dos eventos da carteira (a "linguagem publicada" do módulo).
 * Os consumidores dependem só deste arquivo. Os eventos carregam os dados de que
 * o consumidor precisa (nomes, valores), para que ele não tenha de consultar
 * outros módulos ao processá-los.
 */
export const WALLET_EVENTS = {
  SIGNUP_BONUS_CREDITED: 'wallet.signup-bonus.credited',
  DEPOSIT_COMPLETED: 'wallet.deposit.completed',
  TRANSFER_COMPLETED: 'wallet.transfer.completed',
  TRANSFER_REVERSED: 'wallet.transfer.reversed',
} as const;

export type WalletEventType = (typeof WALLET_EVENTS)[keyof typeof WALLET_EVENTS];

export interface EventParty {
  readonly userId: string;
  readonly name: string;
}

export interface SignupBonusCreditedPayload {
  readonly transactionId: string;
  readonly userId: string;
  readonly amountCents: number;
}

export interface DepositCompletedPayload {
  readonly transactionId: string;
  readonly userId: string;
  readonly amountCents: number;
}

export interface TransferCompletedPayload {
  readonly transactionId: string;
  readonly amountCents: number;
  readonly description: string | null;
  readonly sender: EventParty;
  readonly recipient: EventParty;
}

export interface TransferReversedPayload {
  readonly reversalId: string;
  readonly originalTransactionId: string;
  readonly amountCents: number;
  /** Quem enviou a transferência original e recebe o valor de volta. */
  readonly sender: EventParty;
  /** Quem tinha recebido a transferência e devolve o valor. */
  readonly recipient: EventParty;
}
