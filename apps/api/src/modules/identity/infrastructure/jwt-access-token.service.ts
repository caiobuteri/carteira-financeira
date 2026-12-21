import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfig } from '../../../config/app-config.js';
import { newId } from '../../../shared/domain/id.js';
import { InvalidAccessTokenError } from '../application/auth.errors.js';
import { AccessTokenService, type IssuedAccessToken } from '../application/ports.js';

/**
 * Access token JWT (HS256) de vida curta, só com o necessário: `sub` (id do usuário),
 * `jti`, `iss`, `aud`, `iat` e `exp`. Nenhum dado pessoal vai no token, que é
 * apenas assinado, não cifrado. Algoritmo, emissor e audiência são fixados na
 * verificação (evita ataques de troca de algoritmo, como "alg: none").
 */
@Injectable()
export class JwtAccessTokenService extends AccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {
    super();
  }

  async issue(userId: string): Promise<IssuedAccessToken> {
    const token = await this.jwt.signAsync({ sub: userId }, { jwtid: newId() });
    return { token, expiresInSeconds: this.config.auth.accessTokenTtlSeconds };
  }

  async verify(token: string): Promise<{ userId: string }> {
    let payload: { sub?: unknown };
    try {
      payload = await this.jwt.verifyAsync<{ sub?: unknown }>(token);
    } catch {
      throw new InvalidAccessTokenError();
    }
    if (typeof payload.sub !== 'string') throw new InvalidAccessTokenError();
    return { userId: payload.sub };
  }
}
