import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppConfig } from '../../../config/app-config.js';
import { PrismaClient } from '../../../generated/prisma/client.js';

/**
 * Cliente Prisma 7 com driver adapter (`pg`): o pool de conexões é do node-postgres,
 * o que também permite a instrumentação automática das queries no tracing.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  constructor(config: AppConfig) {
    super({
      adapter: new PrismaPg({
        connectionString: config.database.url,
        max: config.database.poolMax,
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  /**
   * onApplicationShutdown, não onModuleDestroy: o Nest dispara onModuleDestroy na mesma
   * ordem da inicialização (módulos globais primeiro), então o banco fecharia antes de
   * requisições e lotes em andamento terminarem.
   */
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
