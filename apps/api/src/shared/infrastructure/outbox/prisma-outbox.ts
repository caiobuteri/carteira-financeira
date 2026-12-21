import { Injectable } from '@nestjs/common';
import { context, propagation } from '@opentelemetry/api';
import type { Prisma } from '../../../generated/prisma/client.js';
import { Clock } from '../../application/clock.js';
import { Outbox, type OutboxMessage } from '../../application/outbox.js';
import { newId } from '../../domain/id.js';
import { PrismaUnitOfWork } from '../database/prisma-unit-of-work.js';

@Injectable()
export class PrismaOutbox extends Outbox {
  constructor(
    private readonly uow: PrismaUnitOfWork,
    private readonly clock: Clock,
  ) {
    super();
  }

  async add(message: OutboxMessage): Promise<void> {
    // Guarda o contexto W3C (traceparent) da requisição: o consumidor continua o mesmo trace.
    const traceContext: Record<string, string> = {};
    propagation.inject(context.active(), traceContext);

    // transactionClient (e não client): gravar no outbox fora de uma transação
    // anularia a garantia do padrão, então isso falha alto.
    await this.uow.transactionClient.outboxEvent.create({
      data: {
        id: newId(),
        eventType: message.eventType,
        aggregateType: message.aggregateType,
        aggregateId: message.aggregateId,
        payload: message.payload as Prisma.InputJsonObject,
        occurredAt: this.clock.now(),
        ...(Object.keys(traceContext).length > 0 ? { traceContext } : {}),
      },
    });
  }
}
