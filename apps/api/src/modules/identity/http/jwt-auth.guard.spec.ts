import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Public, type AuthenticatedRequest } from '../../../shared/http/auth.js';
import { AuthenticationRequiredError, InvalidAccessTokenError } from '../application/auth.errors.js';
import { AccessTokenService, type IssuedAccessToken } from '../application/ports.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

class FakeAccessTokens extends AccessTokenService {
  async issue(): Promise<IssuedAccessToken> {
    throw new Error('não usado');
  }

  async verify(token: string): Promise<{ userId: string }> {
    if (token !== 'valid-token') throw new InvalidAccessTokenError();
    return { userId: 'user-1' };
  }
}

class SampleController {
  @Public()
  open(): void {}

  closed(): void {}
}

function contextFor(handler: keyof SampleController, authorization?: string) {
  const request = { headers: { authorization } } as unknown as AuthenticatedRequest;
  const response = { setHeader: vi.fn() };
  const context = {
    getHandler: () => SampleController.prototype[handler],
    getClass: () => SampleController,
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ExecutionContext;
  return { context, request, response };
}

describe('JwtAuthGuard', () => {
  const guard = new JwtAuthGuard(new Reflector(), new FakeAccessTokens());

  it('deixa passar rotas @Public sem token', async () => {
    await expect(guard.canActivate(contextFor('open').context)).resolves.toBe(true);
  });

  it('exige token nas demais (deny by default) e anuncia o esquema Bearer', async () => {
    const { context, response } = contextFor('closed');

    await expect(guard.canActivate(context)).rejects.toThrow(AuthenticationRequiredError);
    expect(response.setHeader).toHaveBeenCalledWith('WWW-Authenticate', 'Bearer');
  });

  it('recusa token inválido', async () => {
    const { context, response } = contextFor('closed', 'Bearer forged');

    await expect(guard.canActivate(context)).rejects.toThrow(InvalidAccessTokenError);
    expect(response.setHeader).toHaveBeenCalledWith('WWW-Authenticate', 'Bearer error="invalid_token"');
  });

  it.each(['Basic valid-token', 'Bearer', 'Bearer valid-token extra'])(
    'recusa header malformado: %s',
    async (header) => {
      await expect(guard.canActivate(contextFor('closed', header).context)).rejects.toThrow(
        AuthenticationRequiredError,
      );
    },
  );

  it('com token válido, expõe o usuário na requisição', async () => {
    const { context, request } = contextFor('closed', 'Bearer valid-token');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({ id: 'user-1' });
  });
});
