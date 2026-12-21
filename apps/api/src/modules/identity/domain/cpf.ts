import { InvalidCpfError } from './identity.errors.js';

// Aceita só dígitos ou o formato com pontuação: 123.456.789-09 / 12345678909.
const CPF_FORMAT = /^(\d{3})\.?(\d{3})\.?(\d{3})-?(\d{2})$/;

/**
 * CPF válido (formato + dígitos verificadores). Guarda apenas os 11 dígitos.
 * Nunca é persistido em claro: veja CpfProtector (criptografia + blind index).
 */
export class Cpf {
  private constructor(readonly digits: string) {}

  static parse(raw: string): Cpf {
    const digits = Cpf.extractDigits(raw);
    if (digits === null) throw new InvalidCpfError();
    return new Cpf(digits);
  }

  static isValid(raw: string): boolean {
    return Cpf.extractDigits(raw) !== null;
  }

  /** Exibição com dígitos ocultos, como nos comprovantes bancários: ***.456.789-** */
  masked(): string {
    return `***.${this.digits.slice(3, 6)}.${this.digits.slice(6, 9)}-**`;
  }

  equals(other: Cpf): boolean {
    return this.digits === other.digits;
  }

  /** Evita que o CPF vaze por engano em logs ou interpolação de strings. */
  toString(): string {
    return this.masked();
  }

  toJSON(): string {
    return this.masked();
  }

  private static extractDigits(raw: string): string | null {
    const match = CPF_FORMAT.exec(raw.trim());
    if (!match) return null;

    const digits = match.slice(1).join('');
    // Sequências repetidas (111.111.111-11) passam no cálculo, mas não são CPFs válidos.
    if (/^(\d)\1{10}$/.test(digits)) return null;

    const valid =
      checkDigit(digits, 9) === Number(digits[9]) && checkDigit(digits, 10) === Number(digits[10]);
    return valid ? digits : null;
  }
}

/** Dígito verificador: soma ponderada dos `length` primeiros dígitos, módulo 11. */
function checkDigit(digits: string, length: number): number {
  let sum = 0;
  for (let index = 0; index < length; index++) {
    sum += Number(digits[index]) * (length + 1 - index);
  }
  const remainder = (sum * 10) % 11;
  return remainder === 10 ? 0 : remainder;
}
