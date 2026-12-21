import type { Direction, TransactionStatus, TransactionType } from '../api/types';

const DATE_TIME = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const DATE_TIME_LONG = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeStyle: 'medium' });

export const formatDateTime = (iso: string): string => DATE_TIME.format(new Date(iso));
export const formatDateTimeLong = (iso: string): string => DATE_TIME_LONG.format(new Date(iso));

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/** Como a operação aparece para quem consulta (a mesma transferência é "enviada" para um e "recebida" para o outro). */
export function transactionTitle(item: { type: TransactionType; direction: Direction }): string {
  switch (item.type) {
    case 'SIGNUP_BONUS':
      return 'Bônus de boas-vindas';
    case 'DEPOSIT':
      return 'Depósito';
    case 'TRANSFER':
      return item.direction === 'debit' ? 'Transferência enviada' : 'Transferência recebida';
    case 'REVERSAL':
      return item.direction === 'credit' ? 'Estorno recebido' : 'Transferência estornada';
  }
}

export const STATUS_LABEL: Record<TransactionStatus, string> = {
  COMPLETED: 'Concluída',
  REVERSED: 'Estornada',
};
