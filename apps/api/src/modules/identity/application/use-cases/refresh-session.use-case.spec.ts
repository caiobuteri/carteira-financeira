import { FakeUnitOfWork, FixedClock } from '../../../../../test/support/fakes.js';
import { testConfig } from '../../../../../test/support/test-config.js';
import { RefreshToken, type RefreshTokenProps } from '../../domain/refresh-token.js';
import { InvalidRefreshTokenError, RefreshTokenReusedError } from '../auth.errors.js';
import { AccessTokenService, RefreshTokenRepository, type IssuedAccessToken } from '../ports.js';
import { SessionIssuer } from '../session-issuer.js';
import { RefreshSessionUseCase } from './refresh-session.use-case.js';

type StoredToken = { -readonly [K in keyof RefreshTokenProps]: RefreshTokenProps[K] } & {
  tokenHash: string;
};

class InMemoryRefreshTokens extends RefreshTokenRepository {
  readonly records = new Map<string, StoredToken>();

  async add(token: RefreshToken, tokenHash: string): Promise<void> {
    this.records.set(token.id, {
      id: token.id,
      userId: token.userId,
      familyId: token.familyId,
      expiresAt: token.expiresAt,
      revokedAt: null,
      replacedById: null,
      tokenHash,
    });
  }

  async findByHashForUpdate(tokenHash: string): Promise<RefreshToken | null> {
    const record = [...this.records.values()].find((stored) => stored.tokenHash === tokenHash);
    return record ? RefreshToken.restore(record) : null;
  }

  async markRotated(id: string, replacedById: string, at: Date): Promise<void> {
    const record = this.records.get(id);
    if (!record) throw new Error(`token ${id} inexistente`);
    record.revokedAt = at;
    record.replacedById = replacedById;
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    for (const record of this.records.values()) {
      if (record.familyId === familyId && record.revokedAt === null) record.revokedAt = at;
    }
  }
}

class FakeAccessTokens extends AccessTokenService {
  async issue(userId: string): Promise<IssuedAccessToken> {
    return { token: `access-for-${userId}`, expiresInSeconds: 900 };
  }

  async verify(): Promise<{ userId: string }> {
    throw new Error('não usado');
  }
}

function setup() {
  const uow = new FakeUnitOfWork();
  const clock = new FixedClock();
  const tokens = new InMemoryRefreshTokens();
  const sessions = new SessionIssuer(new FakeAccessTokens(), tokens, clock, testConfig());
  const useCase = new RefreshSessionUseCase(uow, tokens, sessions, clock);
  return { uow, clock, tokens, sessions, useCase };
}

describe('RefreshSessionUseCase', () => {
  it('troca o refresh token por um novo da mesma família e invalida o anterior', async () => {
    const { tokens, sessions, useCase } = setup();
    const login = await sessions.start('user-1');

    const renewed = await useCase.execute(login.refreshToken);

    expect(renewed.accessToken).toBe('access-for-user-1');
    expect(renewed.refreshToken).not.toBe(login.refreshToken);
    const [first, second] = [...tokens.records.values()];
    expect(first?.replacedById).toBe(second?.id);
    expect(second?.familyId).toBe(first?.familyId);
    expect(second?.revokedAt).toBeNull();
  });

  it('reuso de token já trocado revoga a família inteira, e a revogação é confirmada', async () => {
    const { uow, tokens, sessions, useCase } = setup();
    const login = await sessions.start('user-1');
    await useCase.execute(login.refreshToken); // uso legítimo
    const otherLogin = await sessions.start('user-1'); // outra sessão (outra família)

    await expect(useCase.execute(login.refreshToken)).rejects.toThrow(RefreshTokenReusedError);

    const records = [...tokens.records.values()];
    const family = records.filter((record) => record.familyId === records[0]?.familyId);
    expect(family.every((record) => record.revokedAt !== null)).toBe(true);
    // A transação terminou em commit: lançar o erro dentro dela desfaria a revogação.
    expect(uow.rollbacks).toBe(0);
    // Outras sessões do mesmo usuário não são afetadas.
    await expect(useCase.execute(otherLogin.refreshToken)).resolves.toBeDefined();
  });

  it('recusa token desconhecido, ausente ou expirado', async () => {
    const { clock, sessions, useCase } = setup();

    await expect(useCase.execute('token-que-nao-existe')).rejects.toThrow(InvalidRefreshTokenError);
    await expect(useCase.execute(undefined)).rejects.toThrow(InvalidRefreshTokenError);

    const login = await sessions.start('user-1');
    clock.advanceDays(8);
    await expect(useCase.execute(login.refreshToken)).rejects.toThrow(InvalidRefreshTokenError);
  });
});
