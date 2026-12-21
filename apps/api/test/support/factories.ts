import { randomInt, randomUUID } from 'node:crypto';
import type { INestApplicationContext } from '@nestjs/common';
import { SignUpUseCase } from '../../src/modules/onboarding/application/sign-up.use-case.js';
import { validCpf } from './fakes.js';

/** CPF válido e (na prática) único: 9 dígitos aleatórios + dígitos verificadores calculados. */
export function uniqueCpf(): string {
  return validCpf(String(randomInt(0, 1_000_000_000)).padStart(9, '0'));
}

export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}.${randomUUID().slice(0, 8)}@example.com`;
}

export interface SignUpData {
  readonly name: string;
  readonly email: string;
  readonly cpf: string;
  readonly password: string;
}

/**
 * Dados de cadastro únicos. Cada teste cria os próprios usuários, então as suítes
 * podem dividir o mesmo banco sem limpar tabelas entre um teste e outro.
 */
export function signUpData(name = 'Usuária Teste'): SignUpData {
  return { name, email: uniqueEmail(), cpf: uniqueCpf(), password: 'senha-forte-de-teste' };
}

export interface TestUser extends SignUpData {
  readonly id: string;
  readonly walletId: string;
}

/** Cadastra pelo caso de uso real (usuário + carteira com bônus, na mesma transação). */
export async function createUser(app: INestApplicationContext, name?: string): Promise<TestUser> {
  const data = signUpData(name);
  const { user, wallet } = await app.get(SignUpUseCase).execute(data);
  return { ...data, id: user.id, walletId: wallet.walletId };
}
