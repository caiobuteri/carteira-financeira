import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiProblems } from '../../../shared/http/api-docs.js';
import { CurrentUser, type AuthenticatedUser } from '../../../shared/http/auth.js';
import { ACCESS_TOKEN_SECURITY } from '../../../shared/http/swagger.js';
import { GetStatementUseCase, GetWalletUseCase } from '../application/use-cases/queries.js';
import {
  presentStatement,
  presentWallet,
  statementQuerySchema,
  statementResponseSchema,
  walletResponseSchema,
  type StatementQuery,
  type StatementResponse,
  type WalletResponse,
} from './wallet.schemas.js';

@ApiTags('Carteira')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@Controller('wallet')
export class WalletController {
  constructor(
    private readonly getWallet: GetWalletUseCase,
    private readonly getStatement: GetStatementUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Saldo da carteira do usuário autenticado' })
  @ApiOkResponse({ standardSchema: walletResponseSchema })
  @ApiProblems(401)
  async wallet(@CurrentUser() user: AuthenticatedUser): Promise<WalletResponse> {
    return presentWallet(await this.getWallet.execute(user.id));
  }

  @Get('statement')
  @ApiOperation({
    summary: 'Extrato (lançamentos mais recentes primeiro)',
    description: 'Paginação por cursor: repita a chamada com `cursor` = `nextCursor` da página anterior.',
  })
  @ApiOkResponse({ standardSchema: statementResponseSchema })
  @ApiProblems(400, 401)
  async statement(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: statementQuerySchema }) query: StatementQuery,
  ): Promise<StatementResponse> {
    const page = await this.getStatement.execute({
      userId: user.id,
      cursor: query.cursor,
      limit: query.limit,
    });
    return presentStatement(page);
  }
}
