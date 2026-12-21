import { withContainers } from '../support/containers.js';

// E2E da API: só o PostgreSQL. A API não fala com o broker (quem publica é o worker, via outbox).
export default withContainers({ rabbitmq: false });
