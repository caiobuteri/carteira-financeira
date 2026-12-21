import { Module, SetMetadata, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppConfig } from '../../config/app-config.js';

export const STRICT_RATE_LIMIT = 'rate-limit:strict';

/** Limite reduzido para rotas visadas por força bruta (login, cadastro, renovação de sessão). */
export const StrictRateLimit = () => SetMetadata(STRICT_RATE_LIMIT, true);

const reflector = new Reflector();

function isStrict(context: ExecutionContext): boolean {
  return (
    reflector.getAllAndOverride<boolean | undefined>(STRICT_RATE_LIMIT, [
      context.getHandler(),
      context.getClass(),
    ]) === true
  );
}

/**
 * Rate limit por IP e por rota, numa janela de 1 minuto. O armazenamento é em memória:
 * com várias réplicas da API, o próximo passo é um storage compartilhado (Redis).
 * O guard é registrado no AppModule, antes do guard de autenticação.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        throttlers: [
          {
            ttl: 60_000,
            limit: (context: ExecutionContext) =>
              isStrict(context) ? config.rateLimit.strictPerMinute : config.rateLimit.defaultPerMinute,
          },
        ],
        skipIf: () => !config.rateLimit.enabled,
        errorMessage: 'Muitas requisições. Aguarde alguns instantes e tente novamente.',
      }),
    }),
  ],
})
export class RateLimitModule {}
