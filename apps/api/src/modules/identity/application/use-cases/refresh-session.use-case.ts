import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../../../shared/application/clock.js';
import { UnitOfWork } from '../../../../shared/application/unit-of-work.js';
import { InvalidRefreshTokenError, RefreshTokenReusedError } from '../auth.errors.js';
import { RefreshTokenRepository } from '../ports.js';
import { hashRefreshToken, SessionIssuer, type SessionTokens } from '../session-issuer.js';

type RefreshOutcome =
  | { readonly kind: 'rotated'; readonly tokens: SessionTokens }
  | { readonly kind: 'reused'; readonly userId: string; readonly familyId: string }
  | { readonly kind: 'invalid' };

@Injectable()
export class RefreshSessionUseCase {
  private readonly logger = new Logger(RefreshSessionUseCase.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly sessions: SessionIssuer,
    private readonly clock: Clock,
  ) {}

  async execute(refreshToken: string | undefined): Promise<SessionTokens> {
    if (!refreshToken) throw new InvalidRefreshTokenError();

    const outcome = await this.uow.run(() => this.rotate(hashRefreshToken(refreshToken)));

    // Os erros só são lançados depois do commit. No reuso, a revogação da família
    // precisa ficar gravada; lançar dentro da transação a desfaria junto.
    switch (outcome.kind) {
      case 'rotated':
        return outcome.tokens;
      case 'reused':
        this.logger.warn(
          { event: 'refresh_token_reuse', userId: outcome.userId, familyId: outcome.familyId },
          'Reuso de refresh token detectado: família de tokens revogada',
        );
        throw new RefreshTokenReusedError();
      case 'invalid':
        throw new InvalidRefreshTokenError();
    }
  }

  private async rotate(tokenHash: string): Promise<RefreshOutcome> {
    // FOR UPDATE: duas renovações simultâneas com o mesmo token são serializadas;
    // a segunda enxerga o token já trocado.
    const current = await this.refreshTokens.findByHashForUpdate(tokenHash);
    if (!current) return { kind: 'invalid' };

    const now = this.clock.now();
    switch (current.stateAt(now)) {
      case 'active':
        return { kind: 'rotated', tokens: await this.sessions.rotate(current) };
      case 'rotated':
        await this.refreshTokens.revokeFamily(current.familyId, now);
        return { kind: 'reused', userId: current.userId, familyId: current.familyId };
      case 'expired':
      case 'revoked':
        return { kind: 'invalid' };
    }
  }
}
