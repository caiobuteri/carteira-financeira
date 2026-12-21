import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../../config/app-config.js';
import { Clock } from '../../../shared/application/clock.js';
import { newId } from '../../../shared/domain/id.js';
import { RefreshToken } from '../domain/refresh-token.js';
import { AccessTokenService, RefreshTokenRepository } from './ports.js';

export interface SessionTokens {
  readonly accessToken: string;
  readonly accessTokenExpiresIn: number;
  /** Valor opaco entregue uma única vez ao cliente (cookie httpOnly); só o hash é persistido. */
  readonly refreshToken: string;
  readonly refreshTokenExpiresAt: Date;
}

/**
 * Refresh tokens têm 256 bits aleatórios: inviáveis de adivinhar, então um hash
 * rápido (SHA-256) basta e ainda permite busca indexada. Senhas, ao contrário,
 * têm pouca entropia e precisam de um hash lento (argon2).
 */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Emite o par de tokens de uma sessão: access token (JWT curto) + refresh token rotativo. */
@Injectable()
export class SessionIssuer {
  constructor(
    private readonly accessTokens: AccessTokenService,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  /** Login: inaugura uma nova família de refresh tokens. */
  async start(userId: string): Promise<SessionTokens> {
    const { tokens } = await this.issue(userId, newId());
    return tokens;
  }

  /** Renovação: o novo token entra na mesma família e o atual é marcado como trocado. */
  async rotate(current: RefreshToken): Promise<SessionTokens> {
    const { tokens, record } = await this.issue(current.userId, current.familyId);
    await this.refreshTokens.markRotated(current.id, record.id, this.clock.now());
    return tokens;
  }

  private async issue(
    userId: string,
    familyId: string,
  ): Promise<{ tokens: SessionTokens; record: RefreshToken }> {
    const now = this.clock.now();
    const refreshToken = randomBytes(32).toString('base64url');
    const record = RefreshToken.issue({
      id: newId(),
      userId,
      familyId,
      now,
      ttlDays: this.config.auth.refreshTokenTtlDays,
    });

    await this.refreshTokens.add(record, hashRefreshToken(refreshToken), now);
    const access = await this.accessTokens.issue(userId);

    return {
      record,
      tokens: {
        accessToken: access.token,
        accessTokenExpiresIn: access.expiresInSeconds,
        refreshToken,
        refreshTokenExpiresAt: record.expiresAt,
      },
    };
  }
}
