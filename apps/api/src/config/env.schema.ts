import { z } from 'zod';

const port = z.coerce.number().int().min(0).max(65_535);
const positiveInt = z.coerce.number().int().positive();
const cents = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/** Chave binária em base64 (ex.: 32 bytes para AES-256). */
const base64Key = ({ min, exact }: { min: number; exact?: number }) =>
  z.string().refine(
    (value) => {
      const length = Buffer.from(value, 'base64').length;
      return exact === undefined ? length >= min : length === exact;
    },
    exact === undefined
      ? `deve ser uma chave de pelo menos ${min} bytes, em base64`
      : `deve ser uma chave de exatamente ${exact} bytes, em base64`,
  );

const commaSeparated = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);

/**
 * Contrato de configuração da aplicação. É validado no boot (fail fast):
 * com uma variável ausente ou inválida, o processo nem sobe.
 * Segredos não têm valor padrão de propósito.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: port.default(3000),
  SERVICE_NAME: z.string().min(1).default('carteira-api'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: z.stringbool().default(false),

  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'deve ser uma connection string PostgreSQL'),
  DATABASE_POOL_MAX: positiveInt.max(200).default(10),
  DATABASE_TRANSACTION_TIMEOUT_MS: positiveInt.default(10_000),

  JWT_ACCESS_SECRET: z.string().min(32, 'deve ter pelo menos 32 caracteres'),
  JWT_ACCESS_TTL_SECONDS: positiveInt.max(3_600).default(900),
  JWT_ISSUER: z.string().min(1).default('carteira-api'),
  JWT_AUDIENCE: z.string().min(1).default('carteira'),
  REFRESH_TOKEN_TTL_DAYS: positiveInt.max(90).default(7),
  COOKIE_SECURE: z.stringbool().default(true),

  CPF_ENCRYPTION_KEY: base64Key({ min: 32, exact: 32 }),
  CPF_HMAC_KEY: base64Key({ min: 32 }),

  SIGNUP_BONUS_CENTS: cents.default(10_000),
  DEPOSIT_MAX_CENTS: cents.min(1).default(1_000_000),
  TRANSFER_MAX_CENTS: cents.min(1).default(5_000_000),
  REVERSAL_WINDOW_DAYS: z.coerce.number().int().min(0).max(365).default(7),

  IDEMPOTENCY_KEY_TTL_HOURS: positiveInt.max(24 * 30).default(24),

  RATE_LIMIT_ENABLED: z.stringbool().default(true),
  /** Requisições por minuto, por IP e por rota. */
  RATE_LIMIT_DEFAULT_PER_MINUTE: positiveInt.default(120),
  /** Limite das rotas visadas por força bruta: login, cadastro e renovação de sessão. */
  RATE_LIMIT_STRICT_PER_MINUTE: positiveInt.default(10),

  CORS_ORIGINS: commaSeparated.default([]),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  /** A aplicação é servida atrás de TLS: liga HSTS e o upgrade de requisições para HTTPS. */
  ENFORCE_HTTPS: z.stringbool().default(false),
  SWAGGER_ENABLED: z.stringbool().default(true),

  RABBITMQ_URL: z
    .string()
    .regex(/^amqps?:\/\//, 'deve ser uma URL amqp:// ou amqps://')
    .default('amqp://guest:guest@localhost:5672'),
  METRICS_PORT: port.default(9464),
  OUTBOX_POLL_INTERVAL_MS: positiveInt.default(1_000),
  OUTBOX_BATCH_SIZE: positiveInt.max(1_000).default(50),
});

export type Env = z.infer<typeof envSchema>;

/** Valida as variáveis de ambiente. A mensagem lista os problemas, nunca os valores (que podem ser segredos). */
export function validateEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Configuração de ambiente inválida:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
