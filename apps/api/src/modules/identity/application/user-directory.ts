import { Injectable } from '@nestjs/common';
import { Cpf } from '../domain/cpf.js';
import { Email } from '../domain/email.js';
import type { User } from '../domain/user.js';
import { UserRepository } from './ports.js';

export interface UserSummary {
  readonly id: string;
  readonly name: string;
}

/**
 * API pública do módulo de identidade para os demais módulos (a carteira busca o
 * destinatário por e-mail ou CPF, como uma chave Pix). Nenhum outro módulo lê as
 * tabelas de usuários: se identidade virar um serviço separado, só este contrato muda.
 */
@Injectable()
export class UserDirectory {
  constructor(private readonly users: UserRepository) {}

  /** A chave é um e-mail (contém @) ou um CPF, com ou sem pontuação. */
  async findByEmailOrCpf(key: string): Promise<UserSummary | null> {
    const user = key.includes('@') ? await this.findByEmail(key) : await this.findByCpf(key);
    return user && toSummary(user);
  }

  async findById(id: string): Promise<UserSummary | null> {
    const user = await this.users.findById(id);
    return user && toSummary(user);
  }

  /** Nomes de vários usuários numa única consulta (ex.: contrapartes de uma página do extrato). */
  findNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return ids.length === 0 ? Promise.resolve(new Map()) : this.users.findNames(ids);
  }

  private findByEmail(raw: string): Promise<User | null> {
    try {
      return this.users.findByEmail(Email.create(raw));
    } catch {
      return Promise.resolve(null);
    }
  }

  private findByCpf(raw: string): Promise<User | null> {
    return Cpf.isValid(raw) ? this.users.findByCpf(Cpf.parse(raw)) : Promise.resolve(null);
  }
}

function toSummary(user: User): UserSummary {
  return { id: user.id, name: user.name };
}
