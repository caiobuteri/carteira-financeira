import { InvalidEmailError } from './identity.errors.js';

// Validação pragmática: a gramática completa da RFC 5322 aceita formatos que nenhum provedor usa.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_LENGTH = 254;

/**
 * E-mail normalizado (sem espaços nas pontas e em minúsculas). É a chave de login
 * e uma das chaves de busca do destinatário, então duas grafias do mesmo endereço
 * não podem virar duas contas.
 */
export class Email {
  private constructor(readonly value: string) {}

  static create(raw: string): Email {
    const normalized = raw.trim().toLowerCase();
    if (normalized.length > MAX_LENGTH || !EMAIL_PATTERN.test(normalized)) {
      throw new InvalidEmailError();
    }
    return new Email(normalized);
  }

  equals(other: Email): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}
