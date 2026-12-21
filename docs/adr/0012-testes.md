# ADR 0012 — Estratégia de testes com Testcontainers

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

As garantias mais importantes deste sistema não estão no TypeScript: estão no PostgreSQL (`FOR UPDATE`, triggers, `SKIP LOCKED`, advisory locks) e na interação com o RabbitMQ (confirms, DLQ). Um teste que troca o banco por mock não prova nada sobre gasto duplo ou deadlock.

## Decisão

Três níveis na API, todos com **Vitest**:

| Nível                                                     | O que cobre                                                                                                                                                                                                                                                                       | Infraestrutura                                               |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Unitário** (`src/**/*.spec.ts`)                         | Domínio (Money, Wallet, LedgerTransaction, Cpf), casos de uso com fakes em memória, interceptors, filtro de erros, cursores                                                                                                                                                         | nenhuma                                                      |
| **Integração** (`test/integration`)                       | Gasto duplo e transferências cruzadas em paralelo; estornos simultâneos; invariantes do banco (append-only, partida dobrada, saldo negativo); relay do outbox (lease, backoff, réplicas concorrentes); mensageria ponta a ponta com DLQ e duplicatas; limpeza com advisory lock | **PostgreSQL 18 e RabbitMQ 4.4 reais** (Testcontainers)     |
| **E2E** (`test/e2e`)                                      | A aplicação Nest completa via HTTP: cadastro, login, forja de tokens, rotação e reuso de refresh token, dinheiro, estorno, idempotência concorrente, cabeçalhos de segurança, CORS, rate limit, 413, notificações                                                                  | PostgreSQL real; servidor HTTP numa porta efêmera            |

Detalhes que importam:

- Os containers sobem **uma vez por suíte** (global setup), e as migrations reais rodam neles (`prisma migrate deploy`): o schema testado é o de produção.
- Cada teste cria os próprios usuários (CPF e e-mail únicos), então não há limpeza entre testes nem acoplamento de ordem. Os arquivos rodam em série (`fileParallelism: false`); a concorrência que interessa acontece dentro dos testes.
- Depois de cada cenário de concorrência, `expectLedgerConsistent` confere a reconciliação: saldo materializado = soma dos lançamentos, cada operação soma zero, soma global zero e nenhum saldo negativo.
- Nos E2E, o app escuta numa porta real (`127.0.0.1:0`): o supertest não abre e fecha um servidor por requisição, o que quebraria as requisições concorrentes.
- Efeitos assíncronos (notificação criada pelo consumidor) são verificados com `expect.poll`, sem `sleep` fixo.
- O frontend tem testes unitários (Vitest) para o que tem lógica: cliente HTTP (renovação única, repetição, Problem Details), dinheiro, CPF e chaves de idempotência.

## Alternativas consideradas

- **Jest.** O NestJS 12 é ESM-only e o CLI já gera projetos com Vitest; o suporte do Jest a ESM ainda depende de `--experimental-vm-modules`. O Vitest tem a mesma API (`describe/it/expect`), é mais rápido e entende TypeScript e ESM nativamente.
- **SQLite, pg-mem ou mocks do Prisma.** Nenhum reproduz `FOR UPDATE`, triggers adiadas ou `SKIP LOCKED`: os testes passariam e a produção quebraria.
- **Banco de teste compartilhado (docker compose).** Depende de ambiente preparado e vaza estado entre execuções. Com o Testcontainers, `npm run test:integration` funciona em qualquer máquina com Docker, inclusive no CI.

## Consequências

- Os testes de integração e E2E levam dezenas de segundos (subir containers), contra poucos segundos dos unitários. Por isso são scripts separados.
- O CI precisa de Docker; os runners Linux do GitHub Actions já têm.
- Ficaram de fora, por decisão de escopo: testes de carga (k6), testes de mutação e testes de contrato.
