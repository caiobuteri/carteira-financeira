import { z } from 'zod';
import type { StatementPage, WalletSummary } from '../application/use-cases/queries.js';
import type { MoneyMovementResult, TransactionView } from '../application/transaction-view.js';
import { TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../domain/ledger-transaction.js';

// ---------- Requisições ----------

const amountCentsField = z
  .int()
  .positive()
  .meta({ description: 'Valor em centavos (1050 = R$ 10,50).', example: 1050 });

export const depositRequestSchema = z
  .strictObject({ amountCents: amountCentsField })
  .meta({ id: 'DepositRequest' });

export type DepositRequest = z.infer<typeof depositRequestSchema>;

export const transferRequestSchema = z
  .strictObject({
    recipient: z.string().trim().min(3).max(254).meta({
      description: 'E-mail ou CPF (com ou sem pontuação) do destinatário, como uma chave Pix.',
      example: 'joao@example.com',
    }),
    amountCents: amountCentsField,
    description: z.string().trim().max(140).optional().meta({ example: 'Almoço de sexta' }),
  })
  .meta({ id: 'TransferRequest' });

export type TransferRequest = z.infer<typeof transferRequestSchema>;

export const transactionParamsSchema = z.object({
  id: z.uuid({ error: 'Id de transação inválido' }),
});

export type TransactionParams = z.infer<typeof transactionParamsSchema>;

export const statementQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(64).optional(),
});

export type StatementQuery = z.infer<typeof statementQuerySchema>;

// ---------- Respostas ----------

const transactionType = z.enum(TRANSACTION_TYPES);
const transactionStatus = z.enum(TRANSACTION_STATUSES);
const direction = z.enum(['credit', 'debit']).meta({ description: 'Sentido para quem consulta.' });
const counterparty = z
  .object({ name: z.string() })
  .nullable()
  .meta({ description: 'Outro participante; null em depósitos e bônus.' });

export const transactionResponseSchema = z
  .object({
    id: z.uuid(),
    type: transactionType,
    status: transactionStatus,
    direction,
    amountCents: z.int(),
    description: z.string().nullable(),
    counterparty,
    reversesId: z.uuid().nullable().meta({ description: 'Em estornos, a transação estornada.' }),
    reversedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Transaction' });

export type TransactionResponse = z.infer<typeof transactionResponseSchema>;

export const moneyMovementResponseSchema = z
  .object({
    transaction: transactionResponseSchema,
    balanceCents: z.int().meta({ description: 'Saldo de quem executou a operação, após ela.' }),
  })
  .meta({ id: 'MoneyMovement' });

export type MoneyMovementResponse = z.infer<typeof moneyMovementResponseSchema>;

export const walletResponseSchema = z
  .object({ id: z.uuid(), balanceCents: z.int(), currency: z.literal('BRL') })
  .meta({ id: 'Wallet' });

export type WalletResponse = z.infer<typeof walletResponseSchema>;

export const statementResponseSchema = z
  .object({
    items: z.array(
      z
        .object({
          entryId: z.string(),
          transactionId: z.uuid(),
          type: transactionType,
          status: transactionStatus,
          direction,
          amountCents: z.int(),
          balanceAfterCents: z.int(),
          description: z.string().nullable(),
          counterparty,
          reversesId: z.uuid().nullable(),
          reversedAt: z.iso.datetime().nullable(),
          createdAt: z.iso.datetime(),
        })
        .meta({ id: 'StatementItem' }),
    ),
    nextCursor: z
      .string()
      .nullable()
      .meta({ description: 'Envie em `cursor` para a próxima página; null quando acabou.' }),
  })
  .meta({ id: 'Statement' });

export type StatementResponse = z.infer<typeof statementResponseSchema>;

// ---------- Presenters ----------

export function presentTransaction(view: TransactionView): TransactionResponse {
  return {
    id: view.id,
    type: view.type,
    status: view.status,
    direction: view.direction,
    amountCents: view.amount.toNumber(),
    description: view.description,
    counterparty: view.counterparty,
    reversesId: view.reversesId,
    reversedAt: view.reversedAt?.toISOString() ?? null,
    createdAt: view.createdAt.toISOString(),
  };
}

export function presentMovement(result: MoneyMovementResult): MoneyMovementResponse {
  return {
    transaction: presentTransaction(result.transaction),
    balanceCents: result.balance.toNumber(),
  };
}

export function presentWallet(summary: WalletSummary): WalletResponse {
  return { id: summary.walletId, balanceCents: summary.balance.toNumber(), currency: 'BRL' };
}

export function presentStatement(page: StatementPage): StatementResponse {
  return {
    items: page.items.map((item) => ({
      entryId: item.entryId,
      transactionId: item.transactionId,
      type: item.type,
      status: item.status,
      direction: item.direction,
      amountCents: item.amount.toNumber(),
      balanceAfterCents: item.balanceAfter.toNumber(),
      description: item.description,
      counterparty: item.counterparty,
      reversesId: item.reversesId,
      reversedAt: item.reversedAt?.toISOString() ?? null,
      createdAt: item.createdAt.toISOString(),
    })),
    nextCursor: page.nextCursor,
  };
}
