# ADR 0005 — Concorrência com lock pessimista em ordem fixa

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

O requisito "validar se o usuário tem saldo antes da transferência" só vale se ninguém mudar o saldo entre a validação e o débito. Com duas requisições simultâneas, a leitura ingênua ("saldo ≥ valor? então debita") deixa as duas passarem: é o **gasto duplo**. Transferências cruzadas (A→B e B→A ao mesmo tempo) ainda podem causar **deadlock**.

## Decisão

- Isolamento **READ COMMITTED** (o padrão do PostgreSQL) somado a **locks explícitos** onde há disputa por saldo.
- A transferência trava as duas carteiras com `SELECT ... FOR UPDATE ... ORDER BY id`. O PostgreSQL ordena antes de travar (o nó `LockRows` fica acima do `Sort` no plano), então **os locks são sempre adquiridos na mesma ordem**, seja quem for o remetente. Sem ordem circular, não há deadlock.
- O saldo é verificado **depois** do lock, pelo próprio domínio (`Wallet.debit` lança `InsufficientFundsError`). A segunda transferência concorrente espera o lock e já enxerga o saldo atualizado.
- As leituras que não precisam de lock (resolver o destinatário por e-mail ou CPF) acontecem **antes** de travar as carteiras, para que os locks durem o mínimo possível.
- No estorno, a **operação original** é travada primeiro (`FOR UPDATE`), o que serializa pedidos de estorno simultâneos. Depois vêm as carteiras, na mesma ordem fixa.
- Rede de segurança: a Unit of Work repete a transação até 3 vezes, com backoff exponencial e jitter, se o banco abortar por deadlock (`40P01`) ou falha de serialização (`40001`). Os testes mostram que, com a ordem fixa, essa repetição **não é acionada** nas transferências cruzadas.

## Alternativas consideradas

- **Lock otimista (coluna `version` + retry).** Funciona bem com pouca disputa. Uma carteira muito movimentada (um lojista, por exemplo) geraria uma enxurrada de conflitos e retentativas, e o código de retry vaza para o caso de uso.
- **Isolamento `SERIALIZABLE`.** Garante a correção sem lock manual, mas transfere o problema para o tratamento de `40001`, com falsos positivos do SSI e retentativas frequentes sob carga.
- **`UPDATE` condicional atômico** (`UPDATE wallets SET balance = balance - $1 WHERE id = $2 AND balance >= $1`). É elegante para um débito isolado. Aqui a operação envolve duas carteiras, o ledger, a chave de idempotência e o outbox na mesma transação, e o domínio rico (`Wallet`, `LedgerTransaction`) ficaria esvaziado em favor de SQL.
- **Fila ou ator por carteira** (serializar as operações por conta). Escala bem, mas é infraestrutura pesada para o problema.
- **Lock distribuído (Redis).** O banco já é a fonte da verdade, e um lock fora dele traz os problemas clássicos de expiração e de relógio.

## Consequências

- **Gasto duplo é impossível**: 10 transferências simultâneas de R$ 30 com saldo de R$ 100 resultam em exatamente 3 sucessos e 7 recusas por saldo insuficiente (teste de integração).
- 40 transferências cruzadas em paralelo terminam sem deadlock e sem retentativa (teste de integração).
- 5 pedidos de estorno simultâneos da mesma transferência resultam em 1 sucesso e 4 `409 transaction-already-reversed`.
- O custo é a espera: operações na mesma carteira são serializadas. Para uma carteira de pessoa física isso é irrelevante; para carteiras com milhares de operações por segundo, o caminho seria particionar o saldo (sub-contas) ou acumular lançamentos e consolidar.
