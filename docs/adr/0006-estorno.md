# ADR 0006 — Estorno como transação compensatória

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

O enunciado pede que a transferência seja "uma transação passível de reversão em qualquer caso de inconsistência ou por solicitação do usuário". São dois cenários diferentes:

1. **Inconsistência durante a operação** (falha de banco, saldo que mudou, erro no meio do caminho).
2. **Pedido do usuário depois que a operação terminou.**

## Decisão

### 1. Inconsistência: atomicidade

Cada operação roda numa única transação de banco (Unit of Work): débito, crédito, lançamentos, chave de idempotência e evento do outbox. **Qualquer falha desfaz tudo** (rollback). As invariantes no banco (partida dobrada checada no `COMMIT`, saldo não negativo, ledger append-only) também abortam a transação se algo sair do esperado. Não existe estado intermediário visível: ou a transferência aconteceu por inteiro, ou não aconteceu.

### 2. Pedido do usuário: estorno compensatório

O estorno é uma **nova operação** do tipo `REVERSAL`, com lançamentos opostos aos da original, ligada a ela por `reverses_id`. A original **não é apagada nem editada**: só muda o status para `REVERSED` e ganha `reversed_at`, a única alteração que o trigger de guarda permite.

Regras (definidas no planejamento):

| Regra                                           | Resposta quando violada                                  |
| ----------------------------------------------- | -------------------------------------------------------- |
| Só o **remetente** pode pedir                   | 403 `reversal-forbidden` (para o destinatário)           |
| Quem não participa da transação                 | 404 `transaction-not-found` (não revela que ela existe)  |
| Só transferências (não depósito nem bônus)      | 422 `transaction-not-reversible`                         |
| Dentro de **7 dias** (`REVERSAL_WINDOW_DAYS`)   | 422 `reversal-window-expired`                            |
| **Uma única vez**                               | 409 `transaction-already-reversed`                       |
| O destinatário precisa ter o saldo para devolver | 422 `reversal-insufficient-funds`                       |

"Uma única vez" é garantido em três camadas: a verificação de status com a linha travada, o `UNIQUE (reverses_id)` no banco e a idempotência da requisição.

## Alternativas consideradas

- **Apagar ou editar a transferência original.** Destrói a trilha de auditoria; o ledger é append-only justamente para impedir isso.
- **Permitir saldo negativo no estorno** (o destinatário fica devendo). É realista em bancos (chargeback), mas exige cobrança, limites e juros, fora do escopo. A escolha foi recusar o estorno quando não há saldo.
- **Estorno parcial.** Não foi pedido, e complica a regra de "uma única vez".
- **Estorno com aceite do destinatário** (fluxo de disputa). É mais justo com quem recebeu, mas transforma o estorno num processo com estados e prazos. Fica como evolução natural.
- **Saga com compensação automática.** Faria sentido se a transferência envolvesse sistemas externos. Aqui tudo está no mesmo banco, e a transação ACID resolve.

## Consequências

- O histórico conta a verdade: a transferência aparece no extrato como "Estornada" e o estorno aparece como uma nova linha, com o saldo correto depois de cada uma.
- O evento `wallet.transfer.reversed` gera notificação para as duas pessoas.
- Quem recebeu e já gastou o dinheiro não pode ter o estorno executado. Isso é uma decisão de produto, documentada e coberta por teste.
