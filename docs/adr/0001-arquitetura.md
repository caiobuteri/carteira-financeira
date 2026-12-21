# ADR 0001 — Monólito modular com arquitetura hexagonal pragmática

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

O sistema é pequeno em número de funcionalidades (cadastro, login, depósito, transferência, estorno, extrato e notificações), mas mexe com dinheiro: as regras precisam ser fáceis de ler, de testar isoladamente e de defender numa revisão de código. A avaliação pede SOLID e padrões de projeto, e o desenho precisa ser explicável em poucos minutos.

## Decisão

**Um monólito modular em NestJS**, com quatro módulos de negócio e uma camada compartilhada:

| Módulo          | Responsabilidade                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| `identity`      | Usuários, senha, CPF protegido, login, sessões (access + refresh token)                                   |
| `wallet`        | Carteiras, ledger, depósito, transferência, estorno, extrato; publica eventos                             |
| `notifications` | Consome os eventos da carteira e mantém as notificações do usuário                                         |
| `onboarding`    | Orquestra o cadastro: cria o usuário (`identity`) e abre a carteira com bônus (`wallet`) numa transação só |
| `shared`        | Unit of Work, outbox, idempotência, mensageria, Problem Details, rate limit                               |

Dentro de cada módulo, camadas no estilo **portas e adaptadores**:

```
domain/          entidades e value objects puros (Money, Wallet, LedgerTransaction, Cpf, Email), erros de domínio
application/     casos de uso + portas (classes abstratas: WalletRepository, Outbox, Clock, PasswordHasher...)
infrastructure/  adaptadores: repositórios Prisma, argon2, JWT, consumidor RabbitMQ
http/            controllers, schemas zod, guards
```

Regras de dependência:

- `domain` não importa Nest, Prisma nem nada de infraestrutura.
- Casos de uso dependem de **portas**. As portas são classes abstratas, e não interfaces, para servirem de token de injeção do Nest sem strings mágicas.
- Um módulo fala com outro por **contratos públicos**: o `wallet` lê nomes via a porta `WalletHolderDirectory` (adaptada sobre o `UserDirectory` do `identity`), e o `notifications` conhece só o contrato dos eventos (`wallet/contracts/wallet-events.ts`), nunca as tabelas do `wallet`.
- Dois processos saem do mesmo código e da mesma imagem: a **API** (HTTP) e o **worker** (relay do outbox, consumidores e limpeza periódica).

Padrões usados, e onde:

| Padrão                                             | Onde                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------- |
| Repository                                         | `Prisma*Repository` atrás das portas de `application/ports.ts`                |
| Unit of Work (propagação REQUIRED)                 | `PrismaUnitOfWork`, com a transação num `AsyncLocalStorage`                   |
| Value Object                                       | `Money`, `Email`, `Cpf`                                                       |
| Domain Model rico                                  | `Wallet.debit/credit`, `LedgerTransaction.reverse` e `assertReversibleBy`     |
| Transactional Outbox / Inbox                       | `shared/infrastructure/outbox`, `shared/infrastructure/messaging/inbox.ts`    |
| Decorator + Interceptor                            | `@Idempotent()` + `IdempotencyInterceptor`                                    |
| Strategy / Adapter                                 | `PasswordHasher` → `Argon2PasswordHasher`; `EventPublisher` → RabbitMQ        |
| Template Method                                    | `PeriodicTask` (relay do outbox e limpeza compartilham o laço)                |

SOLID na prática:

- **S:** um caso de uso por operação (`TransferUseCase`, `ReverseTransferUseCase`...).
- **O:** um novo consumidor de eventos (e-mail, antifraude) não altera o produtor.
- **L:** qualquer `EventPublisher` serve; os testes usam um `RecordingPublisher`.
- **I:** portas pequenas (`Clock`, `WalletHolderDirectory`) em vez de um "UserService" genérico.
- **D:** casos de uso dependem de abstrações, ligadas aos adaptadores pela injeção de dependência do Nest.

## Alternativas consideradas

- **Microsserviços (carteira, usuários, notificações separados).** Uma transferência viraria uma transação distribuída (saga) sem necessidade, com custo operacional alto para o tamanho do problema. O monólito modular mantém a fronteira entre os módulos e permite extrair o `notifications` depois, porque ele já conversa só por eventos.
- **Camadas "padrão Nest" (controller → service → Prisma).** É mais rápido de escrever, mas mistura regra de negócio com ORM e transação, e os testes passam a depender do banco para tudo.
- **DDD completo com CQRS e event sourcing.** Event sourcing combina com ledger, mas traz projeções, versionamento de eventos e reconstrução de estado. O `ledger_entries` append-only já é o log imutável que importa, com um saldo materializado ao lado.

## Consequências

- Há mais arquivos e alguma cerimônia (portas, adaptadores, mapeamentos) do que num CRUD simples.
- O domínio e os casos de uso são testados sem banco, com fakes em memória e execução rápida.
- As regras críticas ficam em lugares previsíveis: `wallet/domain` e os casos de uso.
- A Unit of Work garante que um caso de uso que chama outro (o cadastro chama "registrar usuário" e "abrir carteira") participe da mesma transação.
