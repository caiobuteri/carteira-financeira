# ADR 0004 — Ledger em partida dobrada com saldo materializado

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

Um campo `saldo` atualizado por `UPDATE` não explica de onde veio o dinheiro, não permite auditoria nem reconciliação, e uma correção apagaria o passado. O requisito de estorno também exige guardar o histórico completo.

## Decisão

Modelo contábil de **partida dobrada**:

- `ledger_transactions`: a operação de negócio (`SIGNUP_BONUS`, `DEPOSIT`, `TRANSFER`, `REVERSAL`), com valor (sempre positivo), carteiras de origem e destino, quem iniciou, descrição, status (`COMPLETED`/`REVERSED`) e o vínculo de estorno (`reverses_id`).
- `ledger_entries`: os lançamentos, com valor com sinal (débito negativo, crédito positivo) e o `balance_after`. **Toda operação tem lançamentos que somam zero.**
- Depósitos e o bônus de cadastro têm contrapartida numa **carteira de sistema** (`CASH_IN`). Ela não tem saldo materializado (`balance` NULL), para não virar uma linha disputada por todo depósito; o saldo dela é a soma dos lançamentos.
- `wallets.balance` é o **saldo materializado** da carteira de usuário, atualizado na mesma transação dos lançamentos. Ler o saldo é O(1).

Garantias no próprio banco (migration inicial), para que nem um bug na aplicação grave um ledger inconsistente:

| Garantia                                                                           | Mecanismo                                              |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Lançamentos nunca mudam nem somem                                                  | trigger `ledger_entries_append_only`                   |
| Cada operação soma zero                                                            | constraint trigger **adiada** (checada no `COMMIT`)    |
| Uma operação só muda de status, e só de `COMPLETED` para `REVERSED`                | trigger `ledger_transactions_guard`                    |
| Saldo de usuário nunca negativo; carteira de sistema sem dono e sem saldo          | `CHECK wallets_kind_consistency_chk`                   |
| No máximo um estorno por operação                                                  | `UNIQUE (reverses_id)`                                 |
| Valor positivo, origem ≠ destino, estorno sempre aponta a original                 | `CHECK`s em `ledger_transactions`                      |
| Usuário com histórico financeiro não é apagado                                     | FKs `ON DELETE RESTRICT`                               |

O extrato lê os lançamentos da carteira em ordem decrescente de `id` (uma sequência do banco), com **paginação por cursor** (keyset, cursor opaco): estável mesmo com inserções novas e sem o custo de `OFFSET`.

## Alternativas consideradas

- **Só a coluna de saldo.** É simples, mas não tem histórico, auditoria nem reconciliação, e o estorno ficaria sem lastro.
- **Só o ledger, com o saldo calculado por `SUM`.** É correto, mas cada leitura custa O(n), e o lock continuaria necessário para validar o saldo na escrita.
- **Event sourcing.** É poderoso, mas traz projeções, snapshots e versionamento de eventos. O ledger append-only já entrega a trilha imutável.

## Consequências

- A **invariante de reconciliação** é verificável a qualquer momento: `wallets.balance = SUM(ledger_entries.amount)` para cada carteira, e a soma global é zero. Os testes de integração verificam isso depois de cada cenário de concorrência.
- Um job periódico de reconciliação, que alertaria divergências em produção, foi considerado e deixado fora do escopo, por decisão conjunta.
- Corrigir um erro é sempre uma nova operação (estorno), nunca uma edição.
