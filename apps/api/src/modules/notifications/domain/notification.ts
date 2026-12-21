import { DomainError } from '../../../shared/domain/domain-error.js';

export const NOTIFICATION_TYPES = [
  'SIGNUP_BONUS',
  'DEPOSIT_COMPLETED',
  'TRANSFER_SENT',
  'TRANSFER_RECEIVED',
  /** Para quem enviou: o estorno pedido foi concluído e o valor voltou. */
  'REVERSAL_COMPLETED',
  /** Para quem recebeu: a transferência foi estornada e o valor saiu da carteira. */
  'TRANSFER_REVERSED',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** O que deve ser avisado a quem: derivado de um evento, ainda sem identidade. */
export interface NotificationDraft {
  readonly userId: string;
  readonly type: NotificationType;
  readonly title: string;
  readonly message: string;
}

export interface Notification {
  readonly id: string;
  readonly userId: string;
  /** string (e não NotificationType): registros antigos podem ter tipos que esta versão não conhece. */
  readonly type: string;
  readonly title: string;
  readonly message: string;
  readonly readAt: Date | null;
  readonly createdAt: Date;
}

export class NotificationNotFoundError extends DomainError {
  readonly code = 'notification-not-found';
  readonly kind = 'not_found';

  constructor() {
    super('Notificação não encontrada.');
  }
}
