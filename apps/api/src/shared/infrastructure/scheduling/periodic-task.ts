import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';

export interface PeriodicTaskOptions {
  readonly name: string;
  readonly intervalMs: number;
  readonly initialDelayMs?: number;
  /** Uma rodada de trabalho. Retornar `true` ("ainda há trabalho") dispara a próxima rodada sem esperar. */
  readonly run: () => Promise<boolean | void>;
}

/**
 * Laço periódico que se reagenda ao fim de cada rodada. Diferente de setInterval,
 * nunca sobrepõe execuções (uma rodada lenta não empilha outras) e para de forma
 * graciosa: `stop()` interrompe a espera e aguarda a rodada em andamento terminar.
 */
export class PeriodicTask {
  private readonly logger: Logger;
  private readonly abort = new AbortController();
  private loop?: Promise<void>;

  constructor(private readonly options: PeriodicTaskOptions) {
    this.logger = new Logger(options.name);
  }

  start(): void {
    this.loop ??= this.runLoop();
  }

  async stop(): Promise<void> {
    this.abort.abort();
    await this.loop;
  }

  private async runLoop(): Promise<void> {
    if (this.options.initialDelayMs) await this.wait(this.options.initialDelayMs);

    while (!this.abort.signal.aborted) {
      let hasMoreWork = false;
      try {
        hasMoreWork = (await this.options.run()) === true;
      } catch (error) {
        // Uma rodada que falha não derruba o laço: a próxima tenta de novo.
        this.logger.error({ err: error }, 'Falha na execução periódica');
      }
      if (!hasMoreWork) await this.wait(this.options.intervalMs);
    }
  }

  private async wait(ms: number): Promise<void> {
    try {
      await sleep(ms, undefined, { signal: this.abort.signal });
    } catch {
      // Espera interrompida pelo stop(): o laço termina na próxima verificação.
    }
  }
}
