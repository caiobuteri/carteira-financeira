# Carteira financeira

[![CI](https://github.com/caiobuteri/carteira-financeira/actions/workflows/ci.yml/badge.svg)](https://github.com/caiobuteri/carteira-financeira/actions/workflows/ci.yml)

Carteira digital em que usuários se cadastram, se autenticam e transferem saldo entre si, com estorno a pedido do remetente. Backend em **NestJS + TypeScript + PostgreSQL**, com ledger em partida dobrada, idempotência, outbox com RabbitMQ e observabilidade completa; frontend em **React**.

- **Sumário:** [Como rodar](#como-rodar) · [Arquitetura](#arquitetura) · [Modelo de dados](#modelo-de-dados) · [Fluxo de uma transferência](#fluxo-de-uma-transferência) · [API](#api) · [Segurança](#segurança) · [Observabilidade](#observabilidade) · [Testes](#testes) · [Decisões e trade-offs](#decisões-e-trade-offs) · [Estrutura](#estrutura-do-repositório)

## O que o sistema faz

- **Cadastro** com nome, e-mail, CPF e senha; a conta nasce com um **bônus de boas-vindas** (R$ 100,00).
- **Autenticação** com access token JWT de 15 min e refresh token rotativo em cookie `httpOnly`, com detecção de reuso.
- **Depósito simulado** e **transferência** por e-mail ou CPF (como uma chave Pix), com o saldo validado sob lock: gasto duplo é impossível.
- **Estorno** pelo remetente, em até 7 dias, uma única vez, se o destinatário ainda tiver saldo. A operação original nunca é apagada.
- **Extrato** a partir do ledger, com o saldo depois de cada lançamento e paginação por cursor.
- **Notificações** geradas de forma assíncrona (outbox → RabbitMQ → consumidor idempotente).
- **Idempotency-Key obrigatória** em toda operação que move dinheiro.

## Como rodar

### Pré-requisitos

- Docker com Docker Compose v2.
- Node.js 24 só para rodar os testes ou a aplicação fora do Docker (`.nvmrc`).

### Subir tudo

```bash
git clone https://github.com/caiobuteri/carteira-financeira.git
cd carteira-financeira
cp .env.example .env
docker compose up -d --build --wait
```

O `--wait` só termina quando tudo está saudável: banco, broker, migrations (job que roda e encerra), API, worker, frontend e a stack de observabilidade.

| Serviço                | Endereço                         | Acesso                                         |
| ---------------------- | -------------------------------- | ---------------------------------------------- |
| **Frontend**           | http://localhost:8080            | crie uma conta na tela                         |
| **API + Swagger**      | http://localhost:3000/docs       | OpenAPI interativo                             |
| Grafana (dashboard)    | http://localhost:3001            | `admin` / `GRAFANA_ADMIN_PASSWORD` do `.env`   |
| Jaeger (traces)        | http://localhost:16686           | —                                              |
| Prometheus (alertas)   | http://localhost:9090            | —                                              |
| RabbitMQ (painel)      | http://localhost:15672           | `RABBITMQ_USER` / `RABBITMQ_PASSWORD` do `.env` |

Todas as portas são publicadas só em `127.0.0.1`. Os segredos do `.env.example` servem **apenas para desenvolvimento local**.

### Roteiro de demonstração

1. Em http://localhost:8080, crie uma conta: ela já começa com R$ 100,00 de bônus.
2. Deposite um valor, transfira para outra conta, veja o extrato e estorne a transferência pelo comprovante. Para ter um destinatário, crie uma segunda conta numa janela anônima ou rode o cadastro do [`docs/api.http`](docs/api.http), que cria `bob.demo@example.com`.
3. Acompanhe as notificações (contador no menu) chegarem pelo worker.
4. No Grafana, o dashboard **Carteira — visão geral** (pasta Carteira) mostra requisições, erros por código, outbox e filas. No Jaeger, busque o serviço `carteira-api` e a operação `POST /api/v1/transfers`: um único trace vai da requisição ao consumo da mensagem.

Para a API direto, sem frontend: **[`docs/api.http`](docs/api.http)** tem o roteiro completo (cadastro, login, depósito, replay de idempotência, transferência, estorno, notificações, refresh e logout) para a extensão REST Client do VS Code.

### Parar

```bash
docker compose down      # mantém os dados (volumes)
docker compose down -v   # apaga também banco, filas e métricas
```

### Desenvolvimento fora do Docker

```bash
docker compose up -d postgres rabbitmq   # só a infraestrutura (se a stack inteira estiver de pé, pare api, worker e web)

cd apps/api
npm ci
npm run db:migrate         # aplica as migrations no PostgreSQL do compose
npm run start:dev          # API em http://localhost:3000 (lê o .env da raiz)
npm run build && npm run start:worker   # worker (outbox, consumidores, limpeza), em outro terminal

cd ../web
npm ci
npm run dev                # http://localhost:5173, com proxy de /api para a porta 3000
```

## Arquitetura

```mermaid
flowchart LR
  browser([Navegador]) -->|":8080"| web["nginx<br/>frontend React"]
  web -->|"/api (mesma origem)"| api["API<br/>NestJS"]
  api -->|"transação: ledger + outbox"| pg[(PostgreSQL)]
  worker["Worker<br/>NestJS"] -->|"relay do outbox<br/>SKIP LOCKED"| pg
  worker -->|"publica (confirm)"| mq[[RabbitMQ]]
  mq -->|"consome (inbox)"| worker
  api -. OTLP .-> jaeger[Jaeger]
  worker -. OTLP .-> jaeger
  prom[Prometheus] -. scrape .-> api
  prom -. scrape .-> worker
  prom -. scrape .-> mq
  grafana[Grafana] --> prom
```

**Monólito modular** com arquitetura hexagonal pragmática ([ADR 0001](docs/adr/0001-arquitetura.md)). A API e o worker são dois processos da mesma imagem.

| Módulo          | Responsabilidade                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------- |
| `identity`      | Usuários, senha (argon2id), CPF protegido, login e sessões                                        |
| `wallet`        | Carteiras, ledger, depósito, transferência, estorno, extrato; publica eventos                     |
| `notifications` | Consome eventos da carteira e mantém as notificações                                              |
| `onboarding`    | Orquestra o cadastro: usuário + carteira + bônus numa transação só                                |
| `shared`        | Unit of Work, outbox, idempotência, mensageria, Problem Details, rate limit                       |

Cada módulo separa `domain` (regras puras), `application` (casos de uso e portas), `infrastructure` (Prisma, argon2, JWT, RabbitMQ) e `http` (controllers e schemas).

## Modelo de dados

```mermaid
erDiagram
  users ||--o| wallets : "possui"
  users ||--o{ refresh_tokens : "sessões"
  users ||--o{ notifications : "recebe"
  wallets ||--o{ ledger_entries : "lançamentos"
  ledger_transactions ||--|{ ledger_entries : "lançamentos que somam zero"
  wallets ||--o{ ledger_transactions : "origem e destino"
  ledger_transactions |o--o| ledger_transactions : "estorna"

  users {
    uuid id PK
    varchar email UK
    char cpf_hash UK "HMAC (blind index)"
    text cpf_encrypted "AES-256-GCM"
    text password_hash "argon2id"
  }
  wallets {
    uuid id PK
    wallet_type type "USER ou SYSTEM"
    uuid owner_id FK
    bigint balance "centavos, CHECK >= 0"
  }
  ledger_transactions {
    uuid id PK
    transaction_type type
    transaction_status status
    bigint amount "centavos, > 0"
    uuid reverses_id UK "só em estornos"
  }
  ledger_entries {
    bigint id PK
    uuid transaction_id FK
    uuid wallet_id FK
    bigint amount "débito < 0, crédito > 0"
    bigint balance_after
  }
```

Tabelas técnicas: `idempotency_keys`, `outbox_events` e `processed_events` (inbox).

- **Dinheiro em centavos inteiros** (`BIGINT`), nunca em ponto flutuante ([ADR 0003](docs/adr/0003-dinheiro-em-centavos.md)).
- **Partida dobrada** com saldo materializado e **invariantes no próprio banco**: lançamentos append-only, soma zero conferida no `COMMIT` por trigger adiado, saldo nunca negativo e no máximo um estorno por operação ([ADR 0004](docs/adr/0004-ledger-partida-dobrada.md)).

## Fluxo de uma transferência

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant A as API
  participant DB as PostgreSQL
  participant W as Worker
  participant MQ as RabbitMQ

  C->>A: POST /transfers (Bearer + Idempotency-Key)
  A->>A: rate limit, JWT, validação (remetente vem do token)
  A->>DB: BEGIN + reserva a Idempotency-Key (ON CONFLICT DO NOTHING)
  A->>DB: SELECT carteiras FOR UPDATE ORDER BY id
  A->>A: debita e credita (saldo verificado com a linha travada)
  A->>DB: operação + 2 lançamentos + saldos + evento no outbox + resposta da chave
  A->>DB: COMMIT (trigger adiado confere a soma zero)
  A-->>C: 201 com o novo saldo
  W->>DB: reivindica eventos (SKIP LOCKED + lease)
  W->>MQ: publica wallet.transfer.completed (confirm)
  MQ->>W: entrega ao consumidor de notificações
  W->>DB: inbox + notificações na mesma transação
```

Qualquer falha antes do `COMMIT` desfaz tudo: não existe transferência pela metade ([ADR 0006](docs/adr/0006-estorno.md)). Concorrência e idempotência: [ADR 0005](docs/adr/0005-concorrencia.md) e [ADR 0007](docs/adr/0007-idempotencia.md).

## API

Prefixo `/api/v1`. Documentação interativa em http://localhost:3000/docs.

| Método | Rota                              | Autenticação                | Descrição                                     |
| ------ | --------------------------------- | --------------------------- | --------------------------------------------- |
| POST   | `/users`                          | —                           | Cadastro (com bônus)                          |
| POST   | `/auth/login`                     | —                           | Login: access token no corpo, refresh no cookie |
| POST   | `/auth/refresh`                   | cookie                      | Renova a sessão (rotação do refresh token)    |
| POST   | `/auth/logout`                    | cookie                      | Revoga a sessão                               |
| GET    | `/users/me`                       | Bearer                      | Perfil (CPF mascarado)                        |
| GET    | `/wallet`                         | Bearer                      | Saldo                                         |
| GET    | `/wallet/statement?limit&cursor`  | Bearer                      | Extrato paginado por cursor                   |
| POST   | `/deposits`                       | Bearer + `Idempotency-Key`  | Depósito simulado                             |
| POST   | `/transfers`                      | Bearer + `Idempotency-Key`  | Transferência por e-mail ou CPF               |
| POST   | `/transfers/:id/reversal`         | Bearer + `Idempotency-Key`  | Estorno                                       |
| GET    | `/transactions/:id`               | Bearer                      | Detalhe de uma operação                       |
| GET    | `/notifications?limit&cursor&unread` | Bearer                   | Notificações                                  |
| POST   | `/notifications/:id/read`         | Bearer                      | Marca uma como lida                           |
| POST   | `/notifications/read-all`         | Bearer                      | Marca todas como lidas                        |
| GET    | `/health/live`, `/health/ready`   | —                           | Probes (fora do prefixo)                      |

Convenções:

- Valores em **centavos** (`amountCents: 2550` = R$ 25,50).
- Erros em **Problem Details (RFC 9457)**, com `code` estável (`insufficient-funds`, `recipient-not-found`, `transaction-already-reversed`...), mensagem em português, `requestId` e `traceId`.
- Replays de idempotência voltam com o cabeçalho `Idempotent-Replayed: true`.

## Segurança

Resumo; detalhes em [ADR 0008](docs/adr/0008-autenticacao.md), [0009](docs/adr/0009-protecao-do-cpf.md) e [0014](docs/adr/0014-seguranca-http.md).

- Senhas com **argon2id**; login com erro genérico e tempo constante (sem enumeração de e-mails).
- **JWT de 15 min** com algoritmo, emissor e audiência fixados; **refresh token opaco**, guardado como hash, rotacionado a cada uso, com **detecção de reuso** que revoga a família inteira.
- **CPF cifrado (AES-256-GCM)** com **blind index (HMAC)** para busca e unicidade; nunca devolvido inteiro nem logado.
- Remetente sempre do token; schemas estritos (campo extra → 400); quem não participa de uma transação recebe 404.
- Rate limit por IP e rota (estrito em login, cadastro e refresh), body limit de 16 KB, helmet, CORS restrito, CSP no frontend.
- Containers sem root, portas só em localhost, segredos obrigatórios e validados no boot.

## Observabilidade

Detalhes em [ADR 0011](docs/adr/0011-observabilidade.md).

- **Logs** JSON (Pino) com `requestId`, `trace_id` e redaction de dados sensíveis.
- **Métricas** Prometheus em porta interna: latência por rota, erros por código, backlog e idade do outbox, eventos consumidos (inclusive duplicatas), filas do RabbitMQ.
- **Dashboard** provisionado no Grafana e **alertas**: outbox atrasado, mensagens na DLQ, taxa de 5xx, reuso de refresh token e força bruta no login.
- **Traces** OpenTelemetry → Jaeger, da requisição HTTP ao consumo da mensagem, passando por cada query.

## Testes

```bash
cd apps/api
npm test                   # unitários: domínio e casos de uso (sem infraestrutura)
npm run test:integration   # PostgreSQL e RabbitMQ reais via Testcontainers (precisa de Docker)
npm run test:e2e           # API completa por HTTP, PostgreSQL real via Testcontainers

cd ../web
npm test                   # cliente HTTP, dinheiro, CPF, idempotência
```

Os de integração provam o que importa num sistema financeiro: gasto duplo com transferências em paralelo, transferências cruzadas sem deadlock, estornos simultâneos, invariantes do banco, relay do outbox com réplicas concorrentes e mensageria com DLQ e duplicatas. Depois de cada cenário, o teste confere a reconciliação do ledger. Estratégia em [ADR 0012](docs/adr/0012-testes.md).

**CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): typecheck, lint, formatação e os três níveis de teste da API; lint, testes e build do frontend; build das imagens Docker e validação do compose. As actions são fixadas por SHA, e o Dependabot mantém dependências e actions atualizadas.

## Decisões e trade-offs

Cada decisão está registrada com contexto, alternativas e consequências em **[`docs/adr`](docs/adr/README.md)**.

Limitações conhecidas e próximos passos:

- **Rate limit em memória:** com várias réplicas da API, precisa de um storage compartilhado (Redis).
- **Enumeração de chaves:** transferir para um e-mail ou CPF sem conta responde `recipient-not-found`, o que revela se a chave existe (como uma consulta de chave Pix). Mitigado por exigir login e por rate limit.
- **Revogação do access token:** um token emitido vale até expirar (no máximo 15 min). Uma lista de bloqueio por `jti` resolveria.
- **Rotação estrita do refresh token:** se a resposta de uma renovação se perder na rede, o usuário precisa entrar de novo. É o preço da detecção de roubo sem janela de tolerância.
- **Estorno recusado quando o destinatário já gastou:** permitir saldo negativo ou um fluxo de disputa são decisões de produto.
- **Notificações por polling** no frontend; SSE ou WebSocket seriam o próximo passo.
- **Fora do escopo combinado:** job de reconciliação, testes de carga (k6), verificação de e-mail, recuperação de senha, MFA e testes de navegador (Playwright).

## Estrutura do repositório

```
apps/
  api/                 NestJS: API e worker
    prisma/            schema e migrations (com triggers e CHECKs do ledger)
    src/modules/       identity, wallet, notifications, onboarding
    src/shared/        unit of work, outbox, idempotência, mensageria, HTTP
    src/observability/ logs, métricas, health checks, tracing
    src/worker/        processo do worker e limpeza periódica
    test/              integração e E2E (Testcontainers)
  web/                 React + Vite, servido por nginx (Dockerfile e nginx/)
docs/
  adr/                 registro de decisões de arquitetura
  api.http             roteiro da API para o REST Client
observability/         Prometheus (scrape e alertas) e Grafana (datasource e dashboard)
docker-compose.yml     stack completa
.github/               CI e Dependabot
```
