import { DomainError } from '../domain/domain-error.js';

export class InvalidCursorError extends DomainError {
  readonly code = 'invalid-cursor';
  readonly kind = 'validation';

  constructor() {
    super('Cursor de paginação inválido.');
  }
}

/**
 * Cursor opaco (base64url) para paginação keyset: o cliente só repassa o valor de
 * `nextCursor`, sem depender do formato interno, que pode mudar sem quebrar a API.
 * O prefixo impede usar o cursor de uma listagem em outra.
 */
export function encodeOpaqueCursor(prefix: string, value: string): string {
  return Buffer.from(`${prefix}:${value}`, 'utf8').toString('base64url');
}

/** Decodifica e valida contra `pattern` (aplicado ao valor, sem o prefixo). Lança InvalidCursorError. */
export function decodeOpaqueCursor(prefix: string, cursor: string, pattern: RegExp): RegExpExecArray {
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  const match = decoded.startsWith(`${prefix}:`) ? pattern.exec(decoded.slice(prefix.length + 1)) : null;
  if (!match) throw new InvalidCursorError();
  return match;
}
