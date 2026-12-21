import { Injectable } from '@nestjs/common';
import { Email } from '../../domain/email.js';
import { InvalidEmailError } from '../../domain/identity.errors.js';
import type { User } from '../../domain/user.js';
import { InvalidCredentialsError } from '../auth.errors.js';
import { PasswordHasher, UserRepository } from '../ports.js';
import { SessionIssuer, type SessionTokens } from '../session-issuer.js';

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

@Injectable()
export class LoginUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly sessions: SessionIssuer,
  ) {}

  async execute(input: LoginInput): Promise<SessionTokens> {
    const user = await this.findUser(input.email);
    // A senha é verificada mesmo sem usuário (contra um hash fictício): o tempo de
    // resposta não pode revelar quais e-mails estão cadastrados.
    const passwordMatches = await this.passwords.verify(input.password, user?.passwordHash);
    if (!user || !passwordMatches) throw new InvalidCredentialsError();

    return this.sessions.start(user.id);
  }

  private async findUser(rawEmail: string): Promise<User | null> {
    try {
      return await this.users.findByEmail(Email.create(rawEmail));
    } catch (error) {
      if (error instanceof InvalidEmailError) return null;
      throw error;
    }
  }
}
