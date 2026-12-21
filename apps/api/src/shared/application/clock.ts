/** Port do relógio: regras que dependem de tempo (ex.: janela de estorno) ficam testáveis. */
export abstract class Clock {
  abstract now(): Date;
}
