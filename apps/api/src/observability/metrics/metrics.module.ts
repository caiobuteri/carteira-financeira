import { Global, Module } from '@nestjs/common';
import { Metrics } from './metrics.js';

/**
 * Global: qualquer módulo pode registrar contadores no registro do processo. O
 * OpsServer fica no módulo raiz de cada processo, que é quem conhece as próprias
 * verificações de prontidão.
 */
@Global()
@Module({
  providers: [Metrics],
  exports: [Metrics],
})
export class MetricsModule {}
