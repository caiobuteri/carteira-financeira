import { Clock } from '../../src/shared/application/clock.js';
import { Outbox, type OutboxMessage } from '../../src/shared/application/outbox.js';
import { UnitOfWork } from '../../src/shared/application/unit-of-work.js';

/** Executa o trabalho e registra se terminou em commit ou rollback. */
export class FakeUnitOfWork extends UnitOfWork {
  commits = 0;
  rollbacks = 0;
  private depth = 0;

  async run<T>(work: () => Promise<T>): Promise<T> {
    this.depth++;
    try {
      const result = await work();
      if (this.depth === 1) this.commits++;
      return result;
    } catch (error) {
      if (this.depth === 1) this.rollbacks++;
      throw error;
    } finally {
      this.depth--;
    }
  }
}

export class FixedClock extends Clock {
  constructor(public current: Date = new Date('2026-12-01T12:00:00.000Z')) {
    super();
  }

  now(): Date {
    return this.current;
  }

  advanceDays(days: number): void {
    this.current = new Date(this.current.getTime() + days * 24 * 60 * 60 * 1000);
  }
}

export class InMemoryOutbox extends Outbox {
  readonly messages: OutboxMessage[] = [];

  async add(message: OutboxMessage): Promise<void> {
    this.messages.push(message);
  }
}

/** Gera um CPF válido (dígitos verificadores corretos) a partir de 9 dígitos. */
export function validCpf(base = '529982247'): string {
  const digits = base.split('').map(Number);
  const checkDigit = (length: number) => {
    let sum = 0;
    for (let index = 0; index < length; index++) sum += (digits[index] ?? 0) * (length + 1 - index);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  digits.push(checkDigit(9));
  digits.push(checkDigit(10));
  return digits.join('');
}
