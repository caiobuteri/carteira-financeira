import { Injectable } from '@nestjs/common';
import { Clock } from '../../../../shared/application/clock.js';
import { UnitOfWork } from '../../../../shared/application/unit-of-work.js';
import { RefreshTokenRepository } from '../ports.js';
import { hashRefreshToken } from '../session-issuer.js';

/**
 * Encerra a sessão revogando a família do refresh token. É idempotente: sem
 * token, ou com token desconhecido, não há nada a fazer. O access token emitido
 * continua válido até expirar (no máximo JWT_ACCESS_TTL_SECONDS); é o preço de
 * um JWT sem estado, mitigado pela vida curta.
 */
@Injectable()
export class LogoutUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly clock: Clock,
  ) {}

  async execute(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;

    await this.uow.run(async () => {
      const current = await this.refreshTokens.findByHashForUpdate(hashRefreshToken(refreshToken));
      if (current) await this.refreshTokens.revokeFamily(current.familyId, this.clock.now());
    });
  }
}
