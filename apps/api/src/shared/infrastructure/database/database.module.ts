import { Global, Module } from '@nestjs/common';
import { UnitOfWork } from '../../application/unit-of-work.js';
import { PrismaUnitOfWork } from './prisma-unit-of-work.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [
    PrismaService,
    PrismaUnitOfWork,
    // A camada de aplicação depende só da abstração (DIP); a infraestrutura usa a classe concreta.
    { provide: UnitOfWork, useExisting: PrismaUnitOfWork },
  ],
  exports: [PrismaService, PrismaUnitOfWork, UnitOfWork],
})
export class DatabaseModule {}
