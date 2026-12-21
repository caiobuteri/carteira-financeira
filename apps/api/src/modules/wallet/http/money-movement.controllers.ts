import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Idempotent } from '../../../shared/idempotency/idempotent.decorator.js';
import { ApiProblems } from '../../../shared/http/api-docs.js';
import { CurrentUser, type AuthenticatedUser } from '../../../shared/http/auth.js';
import { ACCESS_TOKEN_SECURITY } from '../../../shared/http/swagger.js';
import { DepositUseCase } from '../application/use-cases/deposit.use-case.js';
import { GetTransactionUseCase } from '../application/use-cases/queries.js';
import { ReverseTransferUseCase } from '../application/use-cases/reverse-transfer.use-case.js';
import { TransferUseCase } from '../application/use-cases/transfer.use-case.js';
import {
  depositRequestSchema,
  moneyMovementResponseSchema,
  presentMovement,
  presentTransaction,
  transactionParamsSchema,
  transactionResponseSchema,
  transferRequestSchema,
  type DepositRequest,
  type MoneyMovementResponse,
  type TransactionParams,
  type TransactionResponse,
  type TransferRequest,
} from './wallet.schemas.js';

@ApiTags('Depósitos')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@Controller('deposits')
export class DepositsController {
  constructor(private readonly deposit: DepositUseCase) {}

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Depósito simulado na própria carteira',
    description:
      'Num produto real o crédito viria de um evento confirmado do meio de pagamento (Pix, boleto).',
  })
  @ApiCreatedResponse({ standardSchema: moneyMovementResponseSchema })
  @ApiProblems(400, 401, 422, 429)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: depositRequestSchema }) body: DepositRequest,
  ): Promise<MoneyMovementResponse> {
    return presentMovement(await this.deposit.execute({ userId: user.id, amountCents: body.amountCents }));
  }
}

@ApiTags('Transferências')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@Controller('transfers')
export class TransfersController {
  constructor(
    private readonly transfer: TransferUseCase,
    private readonly reverseTransfer: ReverseTransferUseCase,
  ) {}

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Transfere saldo para outro usuário (por e-mail ou CPF)',
    description: 'O remetente é sempre o usuário autenticado. Débito, crédito e lançamentos são atômicos.',
  })
  @ApiCreatedResponse({ standardSchema: moneyMovementResponseSchema })
  @ApiProblems(400, 401, 422, 429)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: transferRequestSchema }) body: TransferRequest,
  ): Promise<MoneyMovementResponse> {
    const result = await this.transfer.execute({
      senderId: user.id,
      recipientKey: body.recipient,
      amountCents: body.amountCents,
      description: body.description || null,
    });
    return presentMovement(result);
  }

  @Post(':id/reversal')
  @Idempotent()
  @ApiOperation({
    summary: 'Estorna uma transferência enviada',
    description:
      'Só o remetente pode pedir, dentro da janela configurada (padrão: 7 dias) e uma única vez. Se o destinatário não tiver mais o saldo, o estorno é recusado (422).',
  })
  @ApiCreatedResponse({ standardSchema: moneyMovementResponseSchema })
  @ApiProblems(400, 401, 403, 404, 409, 422)
  async reverse(
    @CurrentUser() user: AuthenticatedUser,
    @Param({ schema: transactionParamsSchema }) params: TransactionParams,
  ): Promise<MoneyMovementResponse> {
    const result = await this.reverseTransfer.execute({
      requesterId: user.id,
      transactionId: params.id,
    });
    return presentMovement(result);
  }
}

@ApiTags('Transações')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly getTransaction: GetTransactionUseCase) {}

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe de uma transação da qual o usuário participa' })
  @ApiOkResponse({ standardSchema: transactionResponseSchema })
  @ApiProblems(400, 401, 404)
  async findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param({ schema: transactionParamsSchema }) params: TransactionParams,
  ): Promise<TransactionResponse> {
    const view = await this.getTransaction.execute({ userId: user.id, transactionId: params.id });
    return presentTransaction(view);
  }
}
