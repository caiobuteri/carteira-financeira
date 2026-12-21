# ADR 0010 — Transactional outbox, RabbitMQ e consumidor idempotente

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

Depois de uma operação, outras partes do sistema precisam reagir: hoje, as notificações para remetente e destinatário; amanhã, e-mail, antifraude ou contabilidade. Publicar no broker de dentro do caso de uso cria o problema do **dual write**:

- publicar antes do commit e a transação falhar → evento de algo que não aconteceu;
- commitar e a publicação falhar → operação sem evento, perdido para sempre.

## Decisão

### Outbox (produtor)

- O caso de uso grava o evento em `outbox_events` **na mesma transação** da operação. Ou os dois existem, ou nenhum.
- O **worker** (processo separado) roda o relay:
  - reivindica um lote com `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)`, marcando um **lease** de 30 s (`next_attempt_at`). Várias réplicas do worker dividem o trabalho sem se bloquear, e um worker que morre no meio libera o lote quando o lease vence;
  - publica com **publisher confirms** (o broker confirma o recebimento) e marca `published_at`;
  - em caso de falha, reagenda com **backoff exponencial com jitter** (1 s até 5 min) e guarda o `last_error`;
  - publica em ordem de `occurred_at`; com o lote cheio, drena de novo sem esperar o intervalo.
- O evento leva o **contexto do trace** (`traceparent`) da requisição de origem: o trace continua no consumidor (ADR 0011).

### RabbitMQ (transporte)

- Exchange `topic` **`carteira.events`**, com eventos versionados por nome: `wallet.signup-bonus.credited`, `wallet.deposit.completed`, `wallet.transfer.completed` e `wallet.transfer.reversed`.
- Fila **`notifications.wallet-events`** do tipo **quorum** (replicada via Raft), com `x-delivery-limit = 5`. Ao estourar o limite, a mensagem vai pela DLX `carteira.events.dlx` para a **DLQ** `notifications.wallet-events.dlq` (estratégia at-least-once). Um alerta dispara se houver mensagens na DLQ.
- Consumo com `prefetch` limitado e ack manual.

### Inbox (consumidor)

- A entrega é **at-least-once**: o mesmo evento pode chegar duas vezes. O consumidor grava a marca de "processado" em `processed_events (consumer, event_id)` **na mesma transação** do efeito (criar as notificações). Duplicatas viram no-op e aparecem na métrica com `outcome=duplicate`.
- Payload inválido (validado com zod) vai direto para a DLQ, sem travar a fila.

## Alternativas consideradas

- **Publicar direto do caso de uso.** Tem o problema do dual write descrito acima.
- **`@nestjs/outbox`.** Não tem transporte para RabbitMQ, e implementar o padrão à mão deixa cada garantia visível no código.
- **Kafka.** É excelente para streaming com replay e alto volume, mas é mais pesado de operar. Para eventos de domínio roteados para poucos consumidores, o RabbitMQ é mais simples, e o outbox funciona igual com qualquer um dos dois.
- **CDC (Debezium lendo o WAL).** Elimina o polling, mas exige Kafka Connect e mais infraestrutura.
- **`LISTEN/NOTIFY` do PostgreSQL.** Não é durável: com o consumidor fora do ar, a notificação se perde.
- **Criar as notificações dentro da própria transação da transferência.** É o mais simples, mas acopla a carteira às notificações, e qualquer efeito externo (e-mail, push) voltaria ao dual write.

## Consequências

- **A API não depende do broker**: com o RabbitMQ (ou o worker) fora do ar, transferências continuam funcionando e os eventos esperam no outbox. O alerta `OutboxPublicacaoAtrasada` avisa se a fila crescer.
- As notificações são **eventualmente consistentes**: chegam alguns instantes depois da operação, e o frontend atualiza o contador periodicamente.
- Há mais peças para operar (worker, broker, DLQ), compensadas por métricas e alertas específicos.
- Eventos publicados e marcas do inbox são removidos depois de 7 dias pela limpeza periódica.
