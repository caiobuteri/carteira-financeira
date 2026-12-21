import { InvalidCursorError } from '../../../shared/application/opaque-cursor.js';
import { encodeCursor } from '../../wallet/application/statement-cursor.js';
import { decodeNotificationCursor, encodeNotificationCursor } from './notification-cursor.js';

describe('cursor das notificações', () => {
  const position = {
    createdAt: new Date('2026-12-18T02:54:20.537Z'),
    id: '01a28712-6979-757d-91fc-e37b7b4c1608',
  };

  it('faz round-trip de data (ms) e id', () => {
    expect(decodeNotificationCursor(encodeNotificationCursor(position))).toEqual(position);
  });

  it('não aceita o cursor de outra listagem (prefixo diferente)', () => {
    expect(() => decodeNotificationCursor(encodeCursor(10n))).toThrow(InvalidCursorError);
  });
});
