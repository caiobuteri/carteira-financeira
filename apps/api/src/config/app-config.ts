import type { Env } from './env.schema.js';

/**
 * Configuração tipada e agrupada por contexto. É criada uma única vez, a partir
 * do ambiente já validado, e injetada onde for necessária (nada de process.env
 * espalhado pelo código).
 */
export class AppConfig {
  readonly nodeEnv: Env['NODE_ENV'];
  readonly isProduction: boolean;
  readonly serviceName: string;

  readonly http: {
    readonly port: number;
    readonly corsOrigins: readonly string[];
    readonly trustProxy: number;
    readonly enforceHttps: boolean;
    readonly swaggerEnabled: boolean;
  };

  readonly logging: {
    readonly level: Env['LOG_LEVEL'];
    readonly pretty: boolean;
  };

  readonly database: {
    readonly url: string;
    readonly poolMax: number;
    readonly transactionTimeoutMs: number;
  };

  readonly auth: {
    readonly accessTokenSecret: string;
    readonly accessTokenTtlSeconds: number;
    readonly issuer: string;
    readonly audience: string;
    readonly refreshTokenTtlDays: number;
    readonly cookieSecure: boolean;
  };

  readonly crypto: {
    readonly cpfEncryptionKey: Buffer;
    readonly cpfHmacKey: Buffer;
  };

  readonly wallet: {
    readonly signupBonusCents: number;
    readonly depositMaxCents: number;
    readonly transferMaxCents: number;
    readonly reversalWindowDays: number;
    readonly idempotencyKeyTtlHours: number;
  };

  readonly rateLimit: {
    readonly enabled: boolean;
    readonly defaultPerMinute: number;
    readonly strictPerMinute: number;
  };

  readonly messaging: {
    readonly rabbitmqUrl: string;
    readonly outboxPollIntervalMs: number;
    readonly outboxBatchSize: number;
  };

  readonly metrics: {
    readonly port: number;
  };

  constructor(env: Env) {
    this.nodeEnv = env.NODE_ENV;
    this.isProduction = env.NODE_ENV === 'production';
    this.serviceName = env.SERVICE_NAME;

    this.http = {
      port: env.PORT,
      corsOrigins: env.CORS_ORIGINS,
      trustProxy: env.TRUST_PROXY,
      enforceHttps: env.ENFORCE_HTTPS,
      swaggerEnabled: env.SWAGGER_ENABLED,
    };
    this.logging = { level: env.LOG_LEVEL, pretty: env.LOG_PRETTY };
    this.database = {
      url: env.DATABASE_URL,
      poolMax: env.DATABASE_POOL_MAX,
      transactionTimeoutMs: env.DATABASE_TRANSACTION_TIMEOUT_MS,
    };
    this.auth = {
      accessTokenSecret: env.JWT_ACCESS_SECRET,
      accessTokenTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
      cookieSecure: env.COOKIE_SECURE,
    };
    this.crypto = {
      cpfEncryptionKey: Buffer.from(env.CPF_ENCRYPTION_KEY, 'base64'),
      cpfHmacKey: Buffer.from(env.CPF_HMAC_KEY, 'base64'),
    };
    this.wallet = {
      signupBonusCents: env.SIGNUP_BONUS_CENTS,
      depositMaxCents: env.DEPOSIT_MAX_CENTS,
      transferMaxCents: env.TRANSFER_MAX_CENTS,
      reversalWindowDays: env.REVERSAL_WINDOW_DAYS,
      idempotencyKeyTtlHours: env.IDEMPOTENCY_KEY_TTL_HOURS,
    };
    this.rateLimit = {
      enabled: env.RATE_LIMIT_ENABLED,
      defaultPerMinute: env.RATE_LIMIT_DEFAULT_PER_MINUTE,
      strictPerMinute: env.RATE_LIMIT_STRICT_PER_MINUTE,
    };
    this.messaging = {
      rabbitmqUrl: env.RABBITMQ_URL,
      outboxPollIntervalMs: env.OUTBOX_POLL_INTERVAL_MS,
      outboxBatchSize: env.OUTBOX_BATCH_SIZE,
    };
    this.metrics = { port: env.METRICS_PORT };
  }
}
