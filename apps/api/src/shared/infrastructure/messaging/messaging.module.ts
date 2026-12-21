import { Global, Module } from '@nestjs/common';
import { RabbitMqConnection } from './rabbitmq.connection.js';

/** Só o worker importa este módulo: a API não fala com o broker (escreve no outbox). */
@Global()
@Module({
  providers: [RabbitMqConnection],
  exports: [RabbitMqConnection],
})
export class MessagingModule {}
