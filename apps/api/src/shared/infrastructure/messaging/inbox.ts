import { Injectable } from '@nestjs/common';
import { PrismaUnitOfWork } from '../database/prisma-unit-of-work.js';

export type InboxOutcome = 'processed' | 'duplicate';

/**
 * Padrão inbox (consumidor idempotente). O broker entrega at-least-once, então o
 * mesmo evento pode chegar mais de uma vez. A marca "processado" e o efeito do
 * handler são gravados na mesma transação: ou os dois acontecem, ou nenhum.
 *
 * Duas entregas simultâneas do mesmo evento: o segundo INSERT espera no índice
 * único até a primeira transação terminar; se ela confirmou, vira duplicata.
 */
@Injectable()
export class Inbox {
  constructor(private readonly uow: PrismaUnitOfWork) {}

  processOnce(consumer: string, eventId: string, effect: () => Promise<void>): Promise<InboxOutcome> {
    return this.uow.run(async () => {
      const inserted = await this.uow.transactionClient.$executeRaw`
        INSERT INTO processed_events (consumer, event_id)
        VALUES (${consumer}, ${eventId}::uuid)
        ON CONFLICT DO NOTHING`;
      if (inserted === 0) return 'duplicate';

      await effect();
      return 'processed';
    });
  }
}
