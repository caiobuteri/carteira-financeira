import { Global, Module } from '@nestjs/common';
import { Outbox } from '../../application/outbox.js';
import { PrismaOutbox } from './prisma-outbox.js';

@Global()
@Module({
  providers: [{ provide: Outbox, useClass: PrismaOutbox }],
  exports: [Outbox],
})
export class OutboxModule {}
