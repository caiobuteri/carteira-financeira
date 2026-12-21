/**
 * Port da Unit of Work: executa um bloco de trabalho de forma atômica.
 *
 * - Tudo o que os repositórios fizerem dentro de `run` entra na mesma transação.
 * - Chamadas aninhadas participam da transação externa (propagação REQUIRED).
 * - O bloco pode ser reexecutado em caso de deadlock, então não deve ter efeitos
 *   fora do banco (chamadas externas vão para o outbox).
 *
 * É uma classe abstrata, e não uma interface, para servir de token de injeção
 * sem strings mágicas.
 */
export abstract class UnitOfWork {
  abstract run<T>(work: () => Promise<T>): Promise<T>;
}
