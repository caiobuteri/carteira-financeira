import { Injectable } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { AppConfig } from '../../../config/app-config.js';

export const REFRESH_TOKEN_COOKIE = 'refresh_token';

/**
 * O refresh token vive num cookie e nunca é exposto ao JavaScript da página.
 * O access token, de vida curta, fica só em memória no frontend.
 */
@Injectable()
export class RefreshTokenCookie {
  constructor(private readonly config: AppConfig) {}

  read(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[REFRESH_TOKEN_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  write(response: Response, token: string, expiresAt: Date): void {
    response.cookie(REFRESH_TOKEN_COOKIE, token, { ...this.options(), expires: expiresAt });
  }

  clear(response: Response): void {
    response.clearCookie(REFRESH_TOKEN_COOKIE, this.options());
  }

  private options(): CookieOptions {
    return {
      // Inacessível via JavaScript: um XSS não consegue ler o token.
      httpOnly: true,
      // Só trafega por HTTPS (desligado apenas no ambiente local, via COOKIE_SECURE=false).
      secure: this.config.auth.cookieSecure,
      // Não é enviado em requisições iniciadas por outros sites, o que neutraliza CSRF.
      sameSite: 'strict',
      // Só acompanha as rotas de autenticação, não toda requisição da API.
      path: '/api/v1/auth',
    };
  }
}
