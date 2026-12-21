import { z } from 'zod';
import { MalformedEventError, type IntegrationEvent } from '../../../shared/application/integration-event.js';
import { formatBrl } from '../../../shared/domain/currency.js';
import {
  WALLET_EVENTS,
  type DepositCompletedPayload,
  type SignupBonusCreditedPayload,
  type TransferCompletedPayload,
  type TransferReversedPayload,
  type WalletEventType,
} from '../../wallet/contracts/wallet-events.js';
import type { NotificationDraft } from '../domain/notification.js';

// O consumidor não confia cegamente no payload (versões diferentes do produtor e do
// consumidor podem conviver durante um deploy): valida contra o contrato publicado.
// A anotação z.ZodType<Contrato> faz o compilador acusar se schema e contrato divergirem.
const amount = z.int().positive().max(Number.MAX_SAFE_INTEGER);
const party = z.object({ userId: z.uuid(), name: z.string().min(1).max(120) });

const signupBonusSchema: z.ZodType<SignupBonusCreditedPayload> = z.object({
  transactionId: z.uuid(),
  userId: z.uuid(),
  amountCents: amount,
});

const depositSchema: z.ZodType<DepositCompletedPayload> = z.object({
  transactionId: z.uuid(),
  userId: z.uuid(),
  amountCents: amount,
});

const transferSchema: z.ZodType<TransferCompletedPayload> = z.object({
  transactionId: z.uuid(),
  amountCents: amount,
  description: z.string().max(140).nullable(),
  sender: party,
  recipient: party,
});

const reversalSchema: z.ZodType<TransferReversedPayload> = z.object({
  reversalId: z.uuid(),
  originalTransactionId: z.uuid(),
  amountCents: amount,
  sender: party,
  recipient: party,
});

function parse<T>(schema: z.ZodType<T>, event: IntegrationEvent): T {
  const result = schema.safeParse(event.payload);
  if (!result.success) {
    throw new MalformedEventError(`payload de ${event.type} inválido: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

type Composer = (event: IntegrationEvent) => NotificationDraft[];

// `satisfies Record<WalletEventType, ...>`: um evento novo no contrato sem mensagem aqui não compila.
const COMPOSERS = {
  [WALLET_EVENTS.SIGNUP_BONUS_CREDITED]: (event) => {
    const payload = parse(signupBonusSchema, event);
    return [
      {
        userId: payload.userId,
        type: 'SIGNUP_BONUS',
        title: 'Bônus de boas-vindas',
        message: `Você recebeu ${formatBrl(payload.amountCents)} de bônus de boas-vindas.`,
      },
    ];
  },

  [WALLET_EVENTS.DEPOSIT_COMPLETED]: (event) => {
    const payload = parse(depositSchema, event);
    return [
      {
        userId: payload.userId,
        type: 'DEPOSIT_COMPLETED',
        title: 'Depósito confirmado',
        message: `Seu depósito de ${formatBrl(payload.amountCents)} já está disponível na carteira.`,
      },
    ];
  },

  [WALLET_EVENTS.TRANSFER_COMPLETED]: (event) => {
    const payload = parse(transferSchema, event);
    const value = formatBrl(payload.amountCents);
    const note = payload.description ? ` Mensagem: "${payload.description}"` : '';
    return [
      {
        userId: payload.sender.userId,
        type: 'TRANSFER_SENT',
        title: 'Transferência enviada',
        message: `Você enviou ${value} para ${payload.recipient.name}.`,
      },
      {
        userId: payload.recipient.userId,
        type: 'TRANSFER_RECEIVED',
        title: 'Transferência recebida',
        message: `Você recebeu ${value} de ${payload.sender.name}.${note}`,
      },
    ];
  },

  [WALLET_EVENTS.TRANSFER_REVERSED]: (event) => {
    const payload = parse(reversalSchema, event);
    const value = formatBrl(payload.amountCents);
    return [
      {
        userId: payload.sender.userId,
        type: 'REVERSAL_COMPLETED',
        title: 'Estorno concluído',
        message: `O estorno de ${value} enviado para ${payload.recipient.name} foi concluído e o valor voltou para sua carteira.`,
      },
      {
        userId: payload.recipient.userId,
        type: 'TRANSFER_REVERSED',
        title: 'Transferência estornada',
        message: `${payload.sender.name} estornou a transferência de ${value}. O valor foi debitado da sua carteira.`,
      },
    ];
  },
} satisfies Record<WalletEventType, Composer>;

const composers = new Map<string, Composer>(Object.entries(COMPOSERS));

/**
 * Traduz um evento da carteira nas notificações de cada envolvido. Evento de tipo
 * desconhecido devolve lista vazia: não é assunto deste consumidor (e não deve ir para a DLQ).
 */
export function notificationsFor(event: IntegrationEvent): NotificationDraft[] {
  return composers.get(event.type)?.(event) ?? [];
}
