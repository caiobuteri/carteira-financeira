# ADR 0016 — Tarefas periódicas sem @nestjs/schedule

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

O worker tem dois trabalhos recorrentes: o **relay do outbox** (a cada poucos segundos) e a **limpeza** de dados técnicos vencidos (de hora em hora). Com várias réplicas do worker, cada trabalho precisa de garantias diferentes: o relay pode rodar em todas ao mesmo tempo (divide o trabalho com `SKIP LOCKED`), mas a limpeza deve rodar em uma só.

## Decisão

### `PeriodicTask`

Uma classe pequena e testada que:

- é um laço que executa a rodada e só depois espera o intervalo (um `sleep` cancelável). Diferente de `setInterval`, **duas rodadas nunca se sobrepõem**, mesmo que uma demore mais que o intervalo;
- pode **drenar** sem esperar o intervalo quando há mais trabalho (o relay com lote cheio roda de novo na hora);
- registra a falha de uma rodada no log sem derrubar o laço: a próxima rodada tenta de novo;
- no **shutdown**, para de agendar e espera a rodada em andamento terminar (`onModuleDestroy`), antes de as conexões fecharem (`onApplicationShutdown`).

### Limpeza (`HousekeepingJob`)

De hora em hora, em lotes pequenos (para não segurar locks), remove:

| Dado                         | Quando                                   |
| ---------------------------- | ---------------------------------------- |
| Chaves de idempotência       | depois do TTL (24 h)                     |
| Refresh tokens               | vencidos (os revogados ficam até vencer: é com eles que se detecta o reuso) |
| Eventos do outbox            | publicados há mais de 7 dias             |
| Marcas do inbox              | processadas há mais de 7 dias            |

- Só uma réplica executa por vez: a rodada começa com `pg_try_advisory_xact_lock`. Quem não consegue o lock pula a rodada. O lock é de transação e some sozinho no commit, sem risco de ficar preso.
- **Nada financeiro é apagado**: ledger, carteiras e notificações não são tocados.

## Alternativas consideradas

- **`@nestjs/schedule` (cron).** Dispara pelo relógio, mesmo que a execução anterior não tenha terminado, e não coordena réplicas: cada réplica rodaria a limpeza.
- **`pg_cron`.** Coloca a lógica no banco, exige extensão e tira a tarefa do alcance dos testes e da observabilidade da aplicação.
- **CronJob do Kubernetes ou scheduler externo.** É uma boa opção em produção para a limpeza; o relay, por ser contínuo, continuaria no worker.

## Consequências

- O mesmo laço serve aos dois trabalhos, com shutdown limpo e métricas (`carteira_housekeeping_deleted_total`).
- O advisory lock tem teste de integração: com o lock ocupado por outra transação, a rodada é pulada; liberado, a limpeza acontece.
