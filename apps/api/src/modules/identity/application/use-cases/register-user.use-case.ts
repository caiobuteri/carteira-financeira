import { Injectable } from '@nestjs/common';
import { Clock } from '../../../../shared/application/clock.js';
import { newId } from '../../../../shared/domain/id.js';
import { Cpf } from '../../domain/cpf.js';
import { Email } from '../../domain/email.js';
import { normalizeUserName, User } from '../../domain/user.js';
import { PasswordHasher, UserRepository } from '../ports.js';

export interface RegisterUserInput {
  readonly name: string;
  readonly email: string;
  readonly cpf: string;
  readonly password: string;
}

/**
 * Cadastro do usuário em duas etapas, para o módulo de onboarding compor com a
 * abertura da carteira numa única transação:
 * - `prepare` valida e calcula o hash da senha, sem tocar no banco;
 * - `persist` grava, dentro da transação de quem chama.
 * O argon2 é lento de propósito (dezenas de ms) e não deve rodar com uma
 * transação aberta segurando uma conexão do pool.
 */
@Injectable()
export class RegisterUserUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly clock: Clock,
  ) {}

  async prepare(input: RegisterUserInput): Promise<User> {
    // Validações baratas primeiro: dado inválido falha antes do hash.
    const name = normalizeUserName(input.name);
    const email = Email.create(input.email);
    const cpf = Cpf.parse(input.cpf);
    const passwordHash = await this.passwords.hash(input.password);

    return User.register({ id: newId(), name, email, cpf, passwordHash, createdAt: this.clock.now() });
  }

  /** A unicidade de e-mail e CPF é garantida pelo banco (constraint), não por um SELECT prévio sujeito a corrida. */
  persist(user: User): Promise<void> {
    return this.users.add(user);
  }
}
