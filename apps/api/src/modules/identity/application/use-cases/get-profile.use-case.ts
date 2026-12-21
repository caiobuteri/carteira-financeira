import { Injectable } from '@nestjs/common';
import { UserNotFoundError } from '../auth.errors.js';
import { UserRepository } from '../ports.js';

export interface UserProfile {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /** O CPF completo nunca sai da API, nem para o próprio titular. */
  readonly maskedCpf: string;
  readonly createdAt: Date;
}

@Injectable()
export class GetProfileUseCase {
  constructor(private readonly users: UserRepository) {}

  async execute(userId: string): Promise<UserProfile> {
    const user = await this.users.findById(userId);
    if (!user) throw new UserNotFoundError();

    return {
      id: user.id,
      name: user.name,
      email: user.email.value,
      maskedCpf: user.cpf.masked(),
      createdAt: user.createdAt,
    };
  }
}
