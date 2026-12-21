import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AppConfig } from '../../config/app-config.js';
import {
  AccessTokenService,
  PasswordHasher,
  RefreshTokenRepository,
  UserRepository,
} from './application/ports.js';
import { SessionIssuer } from './application/session-issuer.js';
import { GetProfileUseCase } from './application/use-cases/get-profile.use-case.js';
import { LoginUseCase } from './application/use-cases/login.use-case.js';
import { LogoutUseCase } from './application/use-cases/logout.use-case.js';
import { RefreshSessionUseCase } from './application/use-cases/refresh-session.use-case.js';
import { RegisterUserUseCase } from './application/use-cases/register-user.use-case.js';
import { UserDirectory } from './application/user-directory.js';
import { AuthController } from './http/auth.controller.js';
import { JwtAuthGuard } from './http/jwt-auth.guard.js';
import { ProfileController } from './http/profile.controller.js';
import { RefreshTokenCookie } from './http/refresh-token-cookie.js';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher.js';
import { CpfProtector } from './infrastructure/cpf-protector.js';
import { JwtAccessTokenService } from './infrastructure/jwt-access-token.service.js';
import { PrismaRefreshTokenRepository } from './infrastructure/prisma-refresh-token.repository.js';
import { PrismaUserRepository } from './infrastructure/prisma-user.repository.js';

/**
 * Identidade: usuários, credenciais e sessões. Para os outros módulos expõe só
 * o necessário: o cadastro (usado pelo onboarding), o diretório de usuários
 * (usado pela carteira) e a verificação de access token (usada pelo guard global).
 */
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        secret: config.auth.accessTokenSecret,
        signOptions: {
          algorithm: 'HS256',
          expiresIn: config.auth.accessTokenTtlSeconds,
          issuer: config.auth.issuer,
          audience: config.auth.audience,
        },
        verifyOptions: {
          algorithms: ['HS256'],
          issuer: config.auth.issuer,
          audience: config.auth.audience,
          clockTolerance: 5,
        },
      }),
    }),
  ],
  controllers: [AuthController, ProfileController],
  providers: [
    { provide: UserRepository, useClass: PrismaUserRepository },
    { provide: RefreshTokenRepository, useClass: PrismaRefreshTokenRepository },
    { provide: PasswordHasher, useClass: Argon2PasswordHasher },
    { provide: AccessTokenService, useClass: JwtAccessTokenService },
    CpfProtector,
    SessionIssuer,
    RegisterUserUseCase,
    LoginUseCase,
    RefreshSessionUseCase,
    LogoutUseCase,
    GetProfileUseCase,
    UserDirectory,
    RefreshTokenCookie,
    JwtAuthGuard,
  ],
  exports: [AccessTokenService, JwtAuthGuard, RegisterUserUseCase, UserDirectory],
})
export class IdentityModule {}
