import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import amqp, { type AmqpConnectionManager, type ChannelWrapper } from 'amqp-connection-manager';
import type { ConfirmChannel } from 'amqplib';
import { AppConfig } from '../../../config/app-config.js';

/**
 * Conexão com o RabbitMQ com reconexão automática. Os canais são recriados (e a
 * função `setup` reexecutada) a cada reconexão; publicações feitas durante a queda
 * ficam em buffer até o `publishTimeout`.
 */
@Injectable()
export class RabbitMqConnection implements OnApplicationShutdown {
  private readonly logger = new Logger(RabbitMqConnection.name);
  private readonly manager: AmqpConnectionManager;

  constructor(config: AppConfig) {
    this.manager = amqp.connect([config.messaging.rabbitmqUrl], {
      heartbeatIntervalInSeconds: 15,
      reconnectTimeInSeconds: 5,
    });
    // A URL tem credenciais: nunca vai para o log.
    this.manager.on('connect', () => this.logger.log('Conectado ao RabbitMQ'));
    this.manager.on('disconnect', ({ err }) =>
      this.logger.warn({ reason: err?.message }, 'Conexão com o RabbitMQ perdida; reconectando'),
    );
  }

  isConnected(): boolean {
    return this.manager.isConnected();
  }

  /** Canal com publisher confirms: publish() só resolve quando o broker confirma que gravou. */
  createChannel(name: string, setup: (channel: ConfirmChannel) => Promise<void>): ChannelWrapper {
    return this.manager.createChannel({ name, confirm: true, json: false, publishTimeout: 5_000, setup });
  }

  /**
   * Convenção de shutdown do projeto: quem trabalha para em onModuleDestroy; recursos
   * (conexões) fecham em onApplicationShutdown, que o Nest chama depois. Assim nenhum
   * lote em andamento perde a conexão no meio.
   */
  async onApplicationShutdown(): Promise<void> {
    await this.manager.close();
  }
}
