import { decodeCursor, encodeCursor, InvalidCursorError } from './statement-cursor.js';

describe('cursor do extrato', () => {
  it('é opaco e faz round-trip', () => {
    const cursor = encodeCursor(123456789n);

    expect(cursor).not.toContain('123456789');
    expect(decodeCursor(cursor)).toBe(123456789n);
  });

  it.each(['', 'xyz', Buffer.from('e:abc').toString('base64url'), Buffer.from('1').toString('base64url')])(
    'rejeita cursor adulterado (%s)',
    (cursor) => {
      expect(() => decodeCursor(cursor)).toThrow(InvalidCursorError);
    },
  );
});
