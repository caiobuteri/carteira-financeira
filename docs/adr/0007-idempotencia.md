# ADR 0007 — Idempotency-Key obrigatória, gravada na mesma transação

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

Redes falham depois que o servidor já executou a operação: o cliente não recebe a resposta, tenta de novo, e o dinheiro se move duas vezes. Duplo clique e retentativa automática de proxies têm o mesmo efeito.

## Decisão

- As rotas que movem dinheiro (`POST /deposits`, `POST /transfers`, `POST /transfers/:id/reversal`) **exigem** o cabeçalho `Idempotency-Key` (8 a 255 caracteres ASCII imprimíveis; o recomendado é um UUID). Sem ele: 400 `idempotency-key-required`.
- A chave vale **por usuário** (chave primária `user_id + key`): a chave de um usuário não colide com a de outro.
- Implementação (`@Idempotent()` + `IdempotencyInterceptor` + `IdempotencyStore`):
  1. O interceptor abre a Unit of Work **antes** do caso de uso, que participa da mesma transação (propagação REQUIRED).
  2. `INSERT ... ON CONFLICT DO NOTHING` reserva a chave. Uma requisição concorrente com a mesma chave **espera no índice único** até a primeira terminar, sem polling e sem exceção que inutilize a transação.
  3. A chave é gravada junto com a impressão digital da requisição: SHA-256 de método + rota + **JSON canônico** do corpo (chaves ordenadas, então a ordem dos campos não importa).
  4. A resposta de sucesso (status e corpo) é gravada na mesma transação da operação.
- Resultados:
  - chave nova: executa e memoriza;
  - mesma chave e mesmo corpo: devolve a resposta original, com `Idempotent-Replayed: true`, **sem reexecutar**;
  - mesma chave e outro corpo: 422 `idempotency-key-reused`;
  - **falhas não são memorizadas**: o rollback leva a chave junto, então repetir com a mesma chave depois de um "saldo insuficiente" é seguro e pode dar certo.
- As chaves são lembradas por 24 h (`IDEMPOTENCY_KEY_TTL_HOURS`); a limpeza periódica remove as vencidas (ADR 0016).

## Alternativas consideradas

- **`@nestjs/idempotency`.** Guarda a chave num armazenamento separado da transação de negócio. Entre o commit da operação e a gravação da chave existe uma janela em que um retry reexecuta a operação. Aqui a chave e a operação são confirmadas juntas, ou nenhuma das duas.
- **Chave no Redis.** Tem o mesmo problema de atomicidade, e mais uma peça de infraestrutura.
- **Deduplicar por conteúdo** ("mesmo valor para a mesma pessoa em 1 minuto é duplicata"). Recusa operações legítimas: duas pizzas pagas de propósito.
- **Chave opcional.** Clientes que esquecem de mandar ficam desprotegidos justamente onde mais importa. Obrigatória é mais seguro, e o custo para o cliente é gerar um UUID.

## Consequências

- O cliente controla a semântica: uma chave por **intenção** do usuário. O frontend reaproveita a chave enquanto os dados não mudam (retry depois de timeout) e gera outra depois do sucesso.
- 5 requisições simultâneas com a mesma chave resultam em uma execução e 4 replays; simultâneas com corpos diferentes, em 201 + 422 (testes E2E).
- A tabela cresce com o volume de operações; a limpeza por TTL e o índice em `created_at` mantêm o tamanho sob controle.
