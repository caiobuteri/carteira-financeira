import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { ChannelWrapper } from 'amqp-connection-manager';
import { AppConfig } from '../../../config/app-config.js';
import type { IntegrationEvent } from '../../application/integration-event.js';
import { RabbitMqConnection } from './rabbitmq.connection.js';
import { assertTopology, EVENTS_EXCHANGE } from './topology.js';

/** Porta de saída do relay: permite testá-lo sem broker. */
export abstract class EventPublisher {
  /** Resolve só quando o broker confirma que gravou a mensagem (publisher confirm). */
  abstract publish(event: IntegrationEvent, headers: Readonly<Record<string, string>>): Promise<void>;
}

@Injectable()
export class RabbitMqEventPublisher extends EventPublisher implements OnApplicationShutdown {
  private readonly channel: ChannelWrapper;

  constructor(
    connection: RabbitMqConnection,
    private readonly config: AppConfig,
  ) {
    super();
    this.channel = connection.createChannel('outbox-publisher', assertTopology);
  }

  async publish(event: IntegrationEvent, headers: Readonly<Record<string, string>>): Promise<void> {
    // Routing key = tipo do evento: cada fila assina só os padrões que lhe interessam (ex.: wallet.#).
    await this.channel.publish(EVENTS_EXCHANGE, event.type, Buffer.from(JSON.stringify(event)), {
      messageId: event.id,
      type: event.type,
      appId: this.config.serviceName,
      contentType: 'application/json',
      contentEncoding: 'utf-8',
      timestamp: Math.floor(Date.parse(event.occurredAt) / 1000),
      persistent: true,
      headers,
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.channel.close();
  }
}
