import { http } from './http';
import type {
  AccessToken,
  MoneyMovement,
  NotificationPage,
  Page,
  SignUpInput,
  SignUpResult,
  StatementItem,
  Transaction,
  TransferInput,
  UserProfile,
  Wallet,
} from './types';

function query(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined) search.set(key, String(value));
  }
  return search.toString();
}

const segment = encodeURIComponent;

export const authApi = {
  signUp: (input: SignUpInput) =>
    http.request<SignUpResult>('/users', { method: 'POST', body: input, authenticated: false }),

  login: (email: string, password: string) =>
    http.request<AccessToken>('/auth/login', {
      method: 'POST',
      body: { email, password },
      authenticated: false,
    }),

  /** Revoga o refresh token no servidor e apaga o cookie (o JavaScript não consegue: ele é httpOnly). */
  logout: () => http.request<void>('/auth/logout', { method: 'POST', authenticated: false }),

  /** Recarregar a página apaga o access token (ele só existe em memória); o cookie traz a sessão de volta. */
  restoreSession: () => http.refreshSession(),

  me: () => http.request<UserProfile>('/users/me'),
};

export const walletApi = {
  wallet: (signal?: AbortSignal) => http.request<Wallet>('/wallet', { signal }),

  statement: (cursor: string | null, limit: number, signal?: AbortSignal) =>
    http.request<Page<StatementItem>>(`/wallet/statement?${query({ limit, cursor })}`, { signal }),

  transaction: (id: string, signal?: AbortSignal) =>
    http.request<Transaction>(`/transactions/${segment(id)}`, { signal }),

  deposit: (amountCents: number, idempotencyKey: string) =>
    http.request<MoneyMovement>('/deposits', { method: 'POST', body: { amountCents }, idempotencyKey }),

  transfer: (input: TransferInput, idempotencyKey: string) =>
    http.request<MoneyMovement>('/transfers', { method: 'POST', body: input, idempotencyKey }),

  reverse: (transactionId: string, idempotencyKey: string) =>
    http.request<MoneyMovement>(`/transfers/${segment(transactionId)}/reversal`, {
      method: 'POST',
      idempotencyKey,
    }),
};

export const notificationsApi = {
  list: (options: { cursor?: string | null; limit?: number; unreadOnly?: boolean }, signal?: AbortSignal) =>
    http.request<NotificationPage>(
      `/notifications?${query({
        limit: options.limit ?? 20,
        cursor: options.cursor,
        unread: options.unreadOnly ? 'true' : undefined,
      })}`,
      { signal },
    ),

  markRead: (id: string) => http.request<void>(`/notifications/${segment(id)}/read`, { method: 'POST' }),

  markAllRead: () => http.request<void>('/notifications/read-all', { method: 'POST' }),
};
