import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { PUBLIC_ROUTE, type AuthenticatedRequest } from '../../../shared/http/auth.js';
import { AuthenticationRequiredError } from '../application/auth.errors.js';
import { AccessTokenService } from '../application/ports.js';

/**
 * Guard global de autenticação (registrado no AppModule). Valida o access token
 * e expõe o usuário em `request.user`; rotas @Public passam direto.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);

    try {
      if (!token) throw new AuthenticationRequiredError();
      const { userId } = await this.accessTokens.verify(token);
      request.user = { id: userId };
      return true;
    } catch (error) {
      // RFC 6750: um 401 de recurso protegido por Bearer anuncia o esquema esperado.
      http
        .getResponse<Response>()
        .setHeader('WWW-Authenticate', token ? 'Bearer error="invalid_token"' : 'Bearer');
      throw error;
    }
  }
}

function extractBearerToken(header: string | undefined): string | undefined {
  const [scheme, token, ...rest] = header?.split(' ') ?? [];
  return scheme?.toLowerCase() === 'bearer' && token && rest.length === 0 ? token : undefined;
}
