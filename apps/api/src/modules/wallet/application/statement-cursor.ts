import {
  decodeOpaqueCursor,
  encodeOpaqueCursor,
  InvalidCursorError,
} from '../../../shared/application/opaque-cursor.js';

export { InvalidCursorError } from '../../../shared/application/opaque-cursor.js';

const PREFIX = 'e';
const MAX_ENTRY_ID = 9_223_372_036_854_775_807n; // limite do BIGINT do Postgres

/** Cursor do extrato: por dentro, o id do último lançamento visto (sequência do banco). */
export function encodeCursor(entryId: bigint): string {
  return encodeOpaqueCursor(PREFIX, entryId.toString());
}

export function decodeCursor(cursor: string): bigint {
  const [digits = ''] = decodeOpaqueCursor(PREFIX, cursor, /^\d{1,19}$/);
  const entryId = BigInt(digits);
  // Sem esta checagem, um cursor forjado acima do BIGINT viraria erro 500 no banco.
  if (entryId > MAX_ENTRY_ID) throw new InvalidCursorError();
  return entryId;
}
