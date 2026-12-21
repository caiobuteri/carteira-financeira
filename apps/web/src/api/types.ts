// Contratos da API (espelham os schemas documentados no Swagger, em /docs).

export type TransactionType = 'SIGNUP_BONUS' | 'DEPOSIT' | 'TRANSFER' | 'REVERSAL';
export type TransactionStatus = 'COMPLETED' | 'REVERSED';
/** Sentido do ponto de vista de quem consulta. */
export type Direction = 'credit' | 'debit';

export interface UserProfile {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /** Sempre mascarado pelo backend: ***.982.247-** */
  readonly cpf: string;
  readonly createdAt: string;
}

export interface SignUpInput {
  readonly name: string;
  readonly email: string;
  readonly cpf: string;
  readonly password: string;
}

export interface SignUpResult {
  readonly user: UserProfile;
  readonly wallet: { readonly id: string; readonly balanceCents: number };
}

export interface AccessToken {
  readonly accessToken: string;
  readonly tokenType: 'Bearer';
  readonly expiresIn: number;
}

export interface Wallet {
  readonly id: string;
  readonly balanceCents: number;
  readonly currency: 'BRL';
}

interface TransactionFields {
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly direction: Direction;
  /** Sempre positivo; o sentido está em `direction`. */
  readonly amountCents: number;
  readonly description: string | null;
  readonly counterparty: { readonly name: string } | null;
  readonly reversesId: string | null;
  readonly reversedAt: string | null;
  readonly createdAt: string;
}

export interface Transaction extends TransactionFields {
  readonly id: string;
}

export interface MoneyMovement {
  readonly transaction: Transaction;
  /** Saldo de quem executou a operação, depois dela. */
  readonly balanceCents: number;
}

export interface StatementItem extends TransactionFields {
  readonly entryId: string;
  readonly transactionId: string;
  readonly balanceAfterCents: number;
}

export interface Page<T> {
  readonly items: T[];
  readonly nextCursor: string | null;
}

export interface TransferInput {
  /** E-mail ou CPF, como uma chave Pix. */
  readonly recipient: string;
  readonly amountCents: number;
  readonly description?: string;
}

export interface Notification {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly message: string;
  readonly read: boolean;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface NotificationPage extends Page<Notification> {
  readonly unreadCount: number;
}
