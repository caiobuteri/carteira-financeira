# ADR 0002 — PostgreSQL com Prisma 7

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

Precisamos de transações ACID envolvendo várias linhas (duas carteiras, a operação, os lançamentos, a chave de idempotência e o evento do outbox), de locks de linha e de garantias no próprio banco, porque o banco é a última linha de defesa de um sistema financeiro.

## Decisão

**PostgreSQL 18** como banco único, acessado pelo **Prisma 7.10.1** (cliente ESM gerado em `src/generated`, com o driver adapter `pg`).

Recursos do PostgreSQL que a solução usa de propósito:

- `SELECT ... FOR UPDATE` (lock pessimista das carteiras, ver ADR 0005);
- `FOR UPDATE SKIP LOCKED` (vários workers disputando o outbox sem se bloquear);
- **constraint trigger adiada** (`DEFERRABLE INITIALLY DEFERRED`) para validar a partida dobrada no `COMMIT`;
- triggers que tornam o ledger append-only;
- `CHECK` (saldo não negativo e consistência dos tipos);
- `pg_try_advisory_xact_lock` (só uma réplica roda a limpeza);
- índice parcial no outbox (só os pendentes);
- `BIGINT` para centavos e `timestamptz` para datas.

O Prisma cuida do schema, das migrations e das consultas comuns, com tipagem. Onde o ORM não chega (locks, reivindicação de lotes, `ON CONFLICT DO NOTHING`), usamos SQL cru com **tagged templates** (`$queryRaw`), que são parametrizados e imunes a SQL injection.

### Por que Prisma 7.10.1 e não o 8

Na época da implementação, a tag `latest` do npm apontava para o `8.0.0-rc.45`. Release candidate não vai para um sistema financeiro: fixamos a última versão estável da linha 7.

## Alternativas consideradas

- **TypeORM.** É popular no ecossistema Nest, mas a tipagem das consultas é mais fraca e as transações se apoiam em decorators e EntityManager, menos explícitas que a nossa Unit of Work.
- **MikroORM.** Tem Unit of Work e identity map nativos, o que é um ponto forte, mas a curva de aprendizado é maior e o time conhece menos.
- **Drizzle ou Kysely (SQL-first).** São ótimas para SQL tipado. O Prisma ganhou pelas migrations e pela legibilidade do schema; o SQL fino ficou no `$queryRaw`.
- **MongoDB.** Um ledger é naturalmente relacional, e as garantias de que precisamos (locks de linha, constraints, triggers adiadas) são nativas do PostgreSQL.

## Consequências

- As regras que o Prisma não expressa (triggers, `CHECK`s, índice parcial e a carteira de sistema) estão no SQL da migration inicial, comentadas.
- O SQL cru perde parte da tipagem automática; os resultados são tipados por interfaces locais e convertidos em entidades de domínio na hora (`Wallet.restore`, `LedgerTransaction.restore`).
- `prisma generate` roda no build e no typecheck; o cliente gerado não é versionado.
