import { withContainers } from '../support/containers.js';

// Integração: PostgreSQL e RabbitMQ reais (outbox, relay e consumidor precisam do broker).
export default withContainers({ rabbitmq: true });
