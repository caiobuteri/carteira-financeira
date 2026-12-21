import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../shared/application/unit-of-work.js';
import {
  RegisterUserUseCase,
  type RegisterUserInput,
} from '../../identity/application/use-cases/register-user.use-case.js';
import {
  OpenWalletUseCase,
  type OpenedWallet,
} from '../../wallet/application/use-cases/open-wallet.use-case.js';

export interface SignUpResult {
  readonly user: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly maskedCpf: string;
    readonly createdAt: Date;
  };
  readonly wallet: OpenedWallet;
}

/**
 * Cadastro = criar o usuário + abrir a carteira com o bônus, numa única transação:
 * não existe usuário sem carteira. A orquestração é explícita (e não por eventos)
 * porque o resultado precisa ser imediato e atômico; e fica num módulo próprio
 * para que identidade e carteira não dependam uma da outra.
 */
@Injectable()
export class SignUpUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly registerUser: RegisterUserUseCase,
    private readonly openWallet: OpenWalletUseCase,
  ) {}

  async execute(input: RegisterUserInput): Promise<SignUpResult> {
    // Validação e hash da senha (lento) antes de abrir a transação.
    const user = await this.registerUser.prepare(input);

    const wallet = await this.uow.run(async () => {
      await this.registerUser.persist(user);
      return this.openWallet.execute(user.id);
    });

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email.value,
        maskedCpf: user.cpf.masked(),
        createdAt: user.createdAt,
      },
      wallet,
    };
  }
}
