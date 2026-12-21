import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const ACCESS_TOKEN_SECURITY = 'access-token';
export const REFRESH_TOKEN_SECURITY = 'refresh-token';

/**
 * Documentação OpenAPI gerada a partir dos próprios schemas Zod dos endpoints
 * (Standard Schema): o mesmo schema valida, tipa e documenta.
 */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Carteira Financeira API')
    .setDescription(
      [
        'Carteira digital com transferências entre usuários.',
        '',
        '- Autentique em `POST /api/v1/auth/login` e use o `accessToken` no botão **Authorize**.',
        '- Operações que movem dinheiro exigem o header `Idempotency-Key` (ex.: um UUID por tentativa).',
        '- Erros seguem o formato Problem Details (RFC 9457); o campo `code` é estável.',
        '- Valores monetários são sempre inteiros em centavos.',
      ].join('\n'),
    )
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, ACCESS_TOKEN_SECURITY)
    .addCookieAuth('refresh_token', { type: 'apiKey', in: 'cookie' }, REFRESH_TOKEN_SECURITY)
    .build();

  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, config), {
    jsonDocumentUrl: 'docs/openapi.json',
    swaggerOptions: { persistAuthorization: true },
  });
}
