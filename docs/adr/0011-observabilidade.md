# ADR 0011 — Observabilidade: logs, métricas e traces

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

"Monitoramento e logging" é diferencial no teste e requisito em produção. Num fluxo assíncrono (API → outbox → worker → RabbitMQ → consumidor), entender o que aconteceu com uma transferência exige correlacionar as três fontes: logs, métricas e traces.

## Decisão

### Logs: Pino (via nestjs-pino)

- JSON estruturado em produção e legível (pretty) só no desenvolvimento local.
- Cada requisição tem um **request id**: o `X-Request-Id` recebido é aceito se tiver formato seguro (`^[A-Za-z0-9._-]{8,128}$`); senão, um UUID novo. Ele volta na resposta e nos erros (Problem Details), e o nginx gera um na borda.
- Os logs trazem `trace_id` e `span_id`: de uma linha de log se chega ao trace.
- **Redaction**: `Authorization`, cookies, `Set-Cookie`, senhas, hashes, tokens e CPF nunca vão para o log.

### Métricas: Prometheus (prom-client) + Grafana

- Métricas **RED** por rota (template, não a URL crua, para não explodir a cardinalidade): `http_server_request_duration_seconds`.
- Erros por código de domínio: `carteira_api_errors_total{code,status}`.
- Saúde do assíncrono: `carteira_outbox_pending_events`, `carteira_outbox_oldest_pending_age_seconds`, `carteira_outbox_published_total`, `carteira_outbox_publish_failures_total`, `carteira_events_consumed_total{outcome}` e `carteira_housekeeping_deleted_total`; mais as filas do RabbitMQ pelo plugin nativo de Prometheus.
- As métricas ficam numa **porta interna separada** (9464), fora da porta pública da API: ninguém de fora lê `/metrics`.
- Dashboard **provisionado** no Grafana (pasta "Carteira") e **alertas** no Prometheus: outbox atrasado, mensagens na DLQ, taxa de 5xx alta, reuso de refresh token e possível força bruta no login.

### Health checks: Terminus

- `/health/live` (o processo responde) e `/health/ready` (o banco responde), usados pelo Docker. O worker expõe a prontidão na porta de métricas, checando banco e RabbitMQ.

### Traces: OpenTelemetry → Jaeger

- O SDK é carregado com `node --import` **antes** da aplicação, condição para instrumentar módulos ESM.
- Instrumentação automática de HTTP, Express (só os spans de rota; os de middleware viram ruído) e `pg` (cada query é um span).
- Os spans de mensageria são **manuais**: o `traceparent` gravado no outbox é restaurado no relay e no consumidor, e um único trace mostra a requisição HTTP, o commit, a publicação e o consumo. A instrumentação automática do amqplib foi desligada, porque criava spans soltos sem esse vínculo.
- Tracing é **opt-in**: sem `OTEL_EXPORTER_OTLP_ENDPOINT`, o SDK não exporta nada.

## Alternativas consideradas

- **`@nestjs/observe`.** Empacota logs, métricas e traces com convenções próprias. Configurar Pino, prom-client e OpenTelemetry diretamente deixa cada peça visível e substituível, e é o que se encontra na maioria dos times.
- **APM SaaS (Datadog, New Relic).** Resolve tudo de uma vez, mas com lock-in e custo. O OpenTelemetry mantém a instrumentação neutra: trocar o Jaeger por Tempo, Datadog ou Honeycomb muda só o endpoint.
- **Agregação de logs (Loki ou ELK) no compose.** Os logs já saem em JSON no stdout, prontos para qualquer coletor; incluir mais um stack no compose pesaria no ambiente local sem acrescentar ao que está sendo avaliado.

## Consequências

- **Datasource do Jaeger fora do Grafana:** o Jaeger 2.x removeu a API HTTP antiga que o datasource do Grafana consulta (`/api/traces` responde 404). Os traces ficam na UI do Jaeger (porta 16686), com link no dashboard.
- O worker, fora do Docker, usa a porta de métricas 9465 para não colidir com a API rodando na mesma máquina.
- Observabilidade tem custo: um span por query de banco é ótimo para o diagnóstico, mas em produção pediria amostragem (por exemplo, 10% dos traces e 100% dos com erro).
