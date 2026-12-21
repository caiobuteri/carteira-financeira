import { Injectable } from '@nestjs/common';
import type { User as UserRow } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../shared/infrastructure/database/prisma-errors.js';
import { PrismaUnitOfWork } from '../../../shared/infrastructure/database/prisma-unit-of-work.js';
import { UserRepository } from '../application/ports.js';
import type { Cpf } from '../domain/cpf.js';
import { Email } from '../domain/email.js';
import { UserAlreadyExistsError } from '../domain/identity.errors.js';
import { User } from '../domain/user.js';
import { CpfProtector } from './cpf-protector.js';

/** A criptografia do CPF é detalhe de persistência: o domínio só conhece o value object Cpf. */
@Injectable()
export class PrismaUserRepository extends UserRepository {
  constructor(
    private readonly uow: PrismaUnitOfWork,
    private readonly cpfProtector: CpfProtector,
  ) {
    super();
  }

  async add(user: User): Promise<void> {
    try {
      await this.uow.client.user.create({
        data: {
          id: user.id,
          name: user.name,
          email: user.email.value,
          cpfHash: this.cpfProtector.blindIndex(user.cpf),
          cpfEncrypted: this.cpfProtector.encrypt(user.cpf, user.id),
          passwordHash: user.passwordHash,
          createdAt: user.createdAt,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error, 'users_email_key', 'users_cpf_hash_key')) {
        throw new UserAlreadyExistsError();
      }
      throw error;
    }
  }

  async findById(id: string): Promise<User | null> {
    const row = await this.uow.client.user.findUnique({ where: { id } });
    return row && this.toDomain(row);
  }

  async findByEmail(email: Email): Promise<User | null> {
    const row = await this.uow.client.user.findUnique({ where: { email: email.value } });
    return row && this.toDomain(row);
  }

  async findByCpf(cpf: Cpf): Promise<User | null> {
    const row = await this.uow.client.user.findUnique({
      where: { cpfHash: this.cpfProtector.blindIndex(cpf) },
    });
    return row && this.toDomain(row);
  }

  async findNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const rows = await this.uow.client.user.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  private toDomain(row: UserRow): User {
    return User.restore({
      id: row.id,
      name: row.name,
      email: Email.create(row.email),
      cpf: this.cpfProtector.decrypt(row.cpfEncrypted, row.id),
      passwordHash: row.passwordHash,
      createdAt: row.createdAt,
    });
  }
}
