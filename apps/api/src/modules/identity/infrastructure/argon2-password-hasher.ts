import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import { PasswordHasher } from '../application/ports.js';

/**
 * argon2id com os parâmetros mínimos recomendados pela OWASP (19 MiB, 2 iterações,
 * paralelismo 1). Resistente a GPU/ASIC por exigir memória; o salt aleatório e os
 * parâmetros ficam codificados no próprio hash.
 */
const OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

@Injectable()
export class Argon2PasswordHasher extends PasswordHasher {
  private dummyHash?: Promise<string>;

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, OPTIONS);
  }

  async verify(plain: string, hash: string | undefined): Promise<boolean> {
    // Mesmo custo de CPU com ou sem usuário: evita enumeração de e-mails por tempo de resposta.
    const matches = await argon2.verify(hash ?? (await this.getDummyHash()), plain);
    return hash !== undefined && matches;
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= argon2.hash(randomBytes(32).toString('base64'), OPTIONS);
    return this.dummyHash;
  }
}
