import { Prisma } from '../../../generated/prisma/client.js';

/** Códigos SQLSTATE do PostgreSQL que indicam que a transação pode ser repetida com segurança. */
const RETRYABLE_SQLSTATES = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

function isKnownRequestError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError;
}

/**
 * Coleta as strings do `meta` do erro. Com o adapter-pg o formato é, por exemplo:
 * `{ driverAdapterError: { cause: { originalCode: '23505', constraint: { index: 'users_email_key' } } } }`.
 * Percorrer o objeto evita acoplar o código a um caminho que muda entre versões.
 */
function collectStrings(value: unknown, depth = 0): string[] {
  if (depth > 6 || value === null || value === undefined) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((item) => collectStrings(item, depth + 1));
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).flatMap((item) => collectStrings(item, depth + 1));
  }
  return [];
}

/**
 * Violação de unicidade (P2002). Com `constraints`, só retorna true se a
 * violação for de uma dessas constraints (ex.: 'users_email_key').
 */
export function isUniqueViolation(error: unknown, ...constraints: string[]): boolean {
  if (!isKnownRequestError(error) || error.code !== 'P2002') return false;
  if (constraints.length === 0) return true;

  const mentioned = collectStrings(error.meta);
  return constraints.some((name) => mentioned.some((text) => text.includes(name)));
}

/** Deadlock ou falha de serialização: a transação inteira pode ser reexecutada. */
export function isRetryableTransactionError(error: unknown): boolean {
  if (!isKnownRequestError(error)) return false;
  if (error.code === 'P2034') return true;

  const mentioned = collectStrings(error.meta);
  return mentioned.some((text) => RETRYABLE_SQLSTATES.has(text));
}
