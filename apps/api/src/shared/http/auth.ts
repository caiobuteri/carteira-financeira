import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface AuthenticatedUser {
  readonly id: string;
}

export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

export const PUBLIC_ROUTE = 'auth:public';

/**
 * A autenticação é global (deny by default): toda rota exige access token, exceto
 * as marcadas com @Public. Esquecer o decorator gera 401, nunca uma rota aberta.
 */
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);

/**
 * Usuário autenticado da requisição. O remetente de qualquer operação vem daqui
 * (do token), nunca do corpo da requisição.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) {
      // Erro de programação: @CurrentUser em uma rota @Public.
      throw new Error('@CurrentUser usado em uma rota sem autenticação');
    }
    return user;
  },
);
