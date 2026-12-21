# ADR 0013 — Ferramentas, versões e pacotes que ficaram de fora

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

O teste pede NodeJS, NestJS e TypeScript. Dentro disso, as escolhas de versão e de bibliotecas afetam a segurança (patches), a experiência de desenvolvimento e o que dá para defender na revisão de código.

## Decisão

| Ferramenta                    | Versão             | Por quê                                                                                                                                                    |
| ----------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js                       | 24 (LTS)           | Suporte de longo prazo; `fetch`, `process.loadEnvFile` e test runners modernos nativos                                                                      |
| NestJS                        | 12 (ESM)           | Versão atual; ESM-only, por isso imports com `.js`                                                                                                         |
| TypeScript                    | 6.0                | A versão que o Nest CLI fixa                                                                                                                               |
| Zod                           | 4                  | Um schema só gera a validação, o tipo (`z.infer`) e o OpenAPI do Swagger, via o `StandardSchemaValidationPipe` nativo do Nest (padrão Standard Schema)      |
| Prisma                        | 7.10.1             | Última estável; a tag `latest` apontava para um release candidate do 8 (ADR 0002)                                                                          |
| oxlint (+ tsgolint)           | 1.98               | Lint com regras que usam tipos (`no-floating-promises`, `no-misused-promises`), dezenas de vezes mais rápido que o ESLint                                  |
| Prettier                      | 3, `printWidth 110` | O padrão do Nest (80) quebrava demais as assinaturas de casos de uso                                                                                        |
| Vitest                        | 4                  | ADR 0012                                                                                                                                                   |

Configuração própria (`AppConfigModule`): as variáveis de ambiente são validadas com zod **no boot** (a aplicação não sobe com configuração inválida) e expostas como um objeto tipado, injetado pela classe `AppConfig`.

### Pacotes avaliados e não usados

| Pacote                  | Por que ficou de fora                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `@nestjs/idempotency`   | Não grava a chave atomicamente com a transação de negócio (ADR 0007)                                                                           |
| `@nestjs/outbox`        | Não tem transporte para RabbitMQ (ADR 0010)                                                                                                     |
| `@nestjs/observe`       | Convenções próprias; Pino, prom-client e OpenTelemetry diretos são mais transparentes (ADR 0011)                                                |
| `@nestjs/schedule`      | Não coordena réplicas nem evita execuções sobrepostas (ADR 0016)                                                                               |
| `@nestjs/config`        | Funcionaria; o módulo próprio com zod dá um objeto tipado sem `get('CHAVE')` espalhado pelo código                                              |
| `class-validator`       | Decorators duplicam o tipo, a inferência é fraca, e o zod já gera tipo e documentação                                                           |

### Imagem Docker

- Multi-stage: dependências → build → runtime. No runtime só ficam `dist`, `node_modules` de produção e o `package.json`. O `npm prune --omit=dev --omit=optional` tira o CLI do Prisma, que vinha como peer opcional: a imagem caiu de 889 MB para 525 MB.
- Roda como usuário **sem root** (`node`), com `HEALTHCHECK`.
- As migrations rodam num **job separado** (target `migrate`) antes da API subir: a imagem de produção não carrega o CLI do Prisma.
- A API e o worker usam a **mesma imagem**, com comandos diferentes.

## Alternativas consideradas

Estão nas tabelas acima. O critério geral: usar o pacote pronto quando ele entrega a garantia de que precisamos; implementar quando a garantia (atomicidade, coordenação entre réplicas) é justamente o que está sendo avaliado.

## Consequências

- Menos dependências de terceiros nos pontos críticos, e mais código próprio para manter (idempotência, outbox, tarefas periódicas). Cada um tem testes de integração.
- Versões recentes têm menos material de referência. Os desvios estão registrados aqui.
