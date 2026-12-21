import { RefreshToken } from './refresh-token.js';

const now = new Date('2026-12-01T00:00:00.000Z');
const base = { id: 't1', userId: 'u1', familyId: 'f1' };

describe('RefreshToken', () => {
  it('nasce ativo e expira após o TTL', () => {
    const token = RefreshToken.issue({ ...base, now, ttlDays: 7 });

    expect(token.stateAt(now)).toBe('active');
    expect(token.expiresAt.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    expect(token.stateAt(token.expiresAt)).toBe('expired');
  });

  it('distingue token trocado (sinal de roubo) de token revogado', () => {
    const expiresAt = new Date('2027-01-01T00:00:00.000Z');
    const rotated = RefreshToken.restore({ ...base, expiresAt, revokedAt: now, replacedById: 't2' });
    const revoked = RefreshToken.restore({ ...base, expiresAt, revokedAt: now, replacedById: null });

    expect(rotated.stateAt(now)).toBe('rotated');
    expect(revoked.stateAt(now)).toBe('revoked');
  });
});
