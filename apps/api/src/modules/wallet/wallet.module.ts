import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import {
  LedgerRepository,
  StatementReader,
  WalletHolderDirectory,
  WalletRepository,
} from './application/ports.js';
import { TransactionLimits } from './application/transaction-limits.js';
import { DepositUseCase } from './application/use-cases/deposit.use-case.js';
import { OpenWalletUseCase } from './application/use-cases/open-wallet.use-case.js';
import {
  GetStatementUseCase,
  GetTransactionUseCase,
  GetWalletUseCase,
} from './application/use-cases/queries.js';
import { ReverseTransferUseCase } from './application/use-cases/reverse-transfer.use-case.js';
import { TransferUseCase } from './application/use-cases/transfer.use-case.js';
import {
  DepositsController,
  TransactionsController,
  TransfersController,
} from './http/money-movement.controllers.js';
import { WalletController } from './http/wallet.controller.js';
import { IdentityWalletHolderDirectory } from './infrastructure/identity-wallet-holder.directory.js';
import { PrismaLedgerRepository } from './infrastructure/prisma-ledger.repository.js';
import { PrismaStatementReader } from './infrastructure/prisma-statement.reader.js';
import { PrismaWalletRepository } from './infrastructure/prisma-wallet.repository.js';

/** Carteira: saldo, ledger em partida dobrada, depósitos, transferências e estornos. */
@Module({
  imports: [IdentityModule],
  controllers: [WalletController, DepositsController, TransfersController, TransactionsController],
  providers: [
    { provide: WalletRepository, useClass: PrismaWalletRepository },
    { provide: LedgerRepository, useClass: PrismaLedgerRepository },
    { provide: StatementReader, useClass: PrismaStatementReader },
    { provide: WalletHolderDirectory, useClass: IdentityWalletHolderDirectory },
    TransactionLimits,
    OpenWalletUseCase,
    DepositUseCase,
    TransferUseCase,
    ReverseTransferUseCase,
    GetWalletUseCase,
    GetStatementUseCase,
    GetTransactionUseCase,
  ],
  exports: [OpenWalletUseCase],
})
export class WalletModule {}
