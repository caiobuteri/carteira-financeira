import { Body, Controller, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiProblems } from '../../../shared/http/api-docs.js';
import { Public } from '../../../shared/http/auth.js';
import { StrictRateLimit } from '../../../shared/http/rate-limit.js';
import { REFRESH_TOKEN_SECURITY } from '../../../shared/http/swagger.js';
import { InvalidRefreshTokenError, RefreshTokenReusedError } from '../application/auth.errors.js';
import { LoginUseCase } from '../application/use-cases/login.use-case.js';
import { LogoutUseCase } from '../application/use-cases/logout.use-case.js';
import { RefreshSessionUseCase } from '../application/use-cases/refresh-session.use-case.js';
import {
  accessTokenResponseSchema,
  loginRequestSchema,
  presentAccessToken,
  type AccessTokenResponse,
  type LoginRequest,
} from './identity.schemas.js';
import { RefreshTokenCookie } from './refresh-token-cookie.js';

@ApiTags('Autenticação')
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshSessionUseCase: RefreshSessionUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly cookie: RefreshTokenCookie,
  ) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @StrictRateLimit()
  @ApiOperation({
    summary: 'Autentica com e-mail e senha',
    description:
      'Retorna o access token (JWT, 15 min) no corpo e grava o refresh token num cookie httpOnly restrito a /api/v1/auth.',
  })
  @ApiOkResponse({ standardSchema: accessTokenResponseSchema })
  @ApiProblems(400, 401, 429)
  async login(
    @Body({ schema: loginRequestSchema }) body: LoginRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenResponse> {
    const session = await this.loginUseCase.execute(body);
    this.cookie.write(response, session.refreshToken, session.refreshTokenExpiresAt);
    return presentAccessToken(session);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @StrictRateLimit()
  @ApiCookieAuth(REFRESH_TOKEN_SECURITY)
  @ApiOperation({
    summary: 'Renova a sessão (rotação do refresh token)',
    description:
      'Troca o refresh token do cookie por um novo par de tokens. Reapresentar um refresh token já trocado indica roubo: todas as sessões daquele login são revogadas.',
  })
  @ApiOkResponse({ standardSchema: accessTokenResponseSchema })
  @ApiProblems(401, 429)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenResponse> {
    try {
      const session = await this.refreshSessionUseCase.execute(this.cookie.read(request));
      this.cookie.write(response, session.refreshToken, session.refreshTokenExpiresAt);
      return presentAccessToken(session);
    } catch (error) {
      // Um cookie inválido ou revogado não serve para mais nada: o navegador o descarta.
      if (error instanceof InvalidRefreshTokenError || error instanceof RefreshTokenReusedError) {
        this.cookie.clear(response);
      }
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth(REFRESH_TOKEN_SECURITY)
  @ApiOperation({ summary: 'Encerra a sessão (revoga o refresh token e remove o cookie)' })
  @ApiNoContentResponse({ description: 'Sessão encerrada (idempotente).' })
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.logoutUseCase.execute(this.cookie.read(request));
    this.cookie.clear(response);
  }
}
