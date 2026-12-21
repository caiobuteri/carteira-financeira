import { Body, Controller, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiProblems } from '../../../shared/http/api-docs.js';
import { Public } from '../../../shared/http/auth.js';
import { StrictRateLimit } from '../../../shared/http/rate-limit.js';
import {
  cpfField,
  emailField,
  nameField,
  passwordField,
  userProfileResponseSchema,
} from '../../identity/http/identity.schemas.js';
import { SignUpUseCase, type SignUpResult } from '../application/sign-up.use-case.js';

const signUpRequestSchema = z
  .strictObject({ name: nameField, email: emailField, cpf: cpfField, password: passwordField })
  .meta({ id: 'SignUpRequest' });

type SignUpRequest = z.infer<typeof signUpRequestSchema>;

const signUpResponseSchema = z
  .object({
    user: userProfileResponseSchema,
    wallet: z.object({
      id: z.uuid(),
      balanceCents: z.int().meta({ description: 'Já inclui o bônus de boas-vindas.', example: 10000 }),
    }),
  })
  .meta({ id: 'SignUpResponse' });

type SignUpResponse = z.infer<typeof signUpResponseSchema>;

@ApiTags('Usuários')
@Controller('users')
export class SignUpController {
  constructor(private readonly signUp: SignUpUseCase) {}

  @Post()
  @Public()
  @StrictRateLimit()
  @ApiOperation({
    summary: 'Cadastro: cria o usuário e abre a carteira com o bônus de boas-vindas',
    description: 'Depois do cadastro, autentique em POST /api/v1/auth/login.',
  })
  @ApiCreatedResponse({ standardSchema: signUpResponseSchema })
  @ApiProblems(400, 409, 429)
  async create(@Body({ schema: signUpRequestSchema }) body: SignUpRequest): Promise<SignUpResponse> {
    return present(await this.signUp.execute(body));
  }
}

function present(result: SignUpResult): SignUpResponse {
  return {
    user: {
      id: result.user.id,
      name: result.user.name,
      email: result.user.email,
      cpf: result.user.maskedCpf,
      createdAt: result.user.createdAt.toISOString(),
    },
    wallet: { id: result.wallet.walletId, balanceCents: result.wallet.balance.toNumber() },
  };
}
