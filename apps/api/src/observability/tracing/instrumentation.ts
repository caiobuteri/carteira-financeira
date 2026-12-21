/**
 * Bootstrap do OpenTelemetry. Precisa rodar ANTES de qualquer import da aplicação,
 * para conseguir instrumentar http, express, pg, pino e Nest quando forem carregados:
 *
 *   node --import ./dist/observability/tracing/instrumentation.js dist/main.js
 *
 * Desligado por padrão: só liga com OTEL_EXPORTER_OTLP_ENDPOINT definido (o compose
 * aponta para o Jaeger). Desligado, não carrega nem os pacotes do SDK.
 */
import { register } from 'node:module';

const IGNORED_PATHS = ['/health/live', '/health/ready', '/metrics'];

async function startTracing(endpoint: string): Promise<void> {
  const [
    { diag, DiagConsoleLogger, DiagLogLevel },
    { getNodeAutoInstrumentations },
    { OTLPTraceExporter },
    { resourceFromAttributes },
    { NodeSDK },
    { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION },
    { createAddHookMessageChannel },
    { ExpressLayerType },
  ] = await Promise.all([
    import('@opentelemetry/api'),
    import('@opentelemetry/auto-instrumentations-node'),
    import('@opentelemetry/exporter-trace-otlp-http'),
    import('@opentelemetry/resources'),
    import('@opentelemetry/sdk-node'),
    import('@opentelemetry/semantic-conventions'),
    import('import-in-the-middle'),
    import('@opentelemetry/instrumentation-express'),
  ]);

  diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.WARN);

  // A aplicação é ESM: o hook de loader permite instrumentar módulos importados com `import`.
  // Com o canal de mensagens, só os módulos que alguma instrumentação pediu são interceptados.
  const { registerOptions, waitForAllMessagesAcknowledged } = createAddHookMessageChannel();
  register('import-in-the-middle/hook.mjs', import.meta.url, registerOptions);

  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env.SERVICE_NAME ?? 'carteira-api',
      [ATTR_SERVICE_VERSION]: process.env.npm_package_version ?? '1.0.0',
    }),
    traceExporter: new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, '')}/v1/traces` }),
    instrumentations: [
      getNodeAutoInstrumentations({
        // Ruído sem valor diagnóstico.
        '@opentelemetry/instrumentation-fs': { enabled: false },
        '@opentelemetry/instrumentation-dns': { enabled: false },
        '@opentelemetry/instrumentation-net': { enabled: false },
        // Spans de mensageria são manuais: o contexto vem do outbox, não da chamada de publish.
        '@opentelemetry/instrumentation-amqplib': { enabled: false },
        // Só o handler da rota interessa; um span por middleware (cors, helmet, parsers) é ruído.
        '@opentelemetry/instrumentation-express': {
          ignoreLayersType: [ExpressLayerType.MIDDLEWARE, ExpressLayerType.ROUTER],
        },
        // O Express 5 usa o pacote `router` por baixo; instrumentá-lo também duplicaria cada camada.
        '@opentelemetry/instrumentation-router': { enabled: false },
        '@opentelemetry/instrumentation-http': {
          ignoreIncomingRequestHook: (request) => IGNORED_PATHS.includes(request.url?.split('?')[0] ?? ''),
        },
      }),
    ],
  });
  sdk.start();
  await waitForAllMessagesAcknowledged();

  // Esvazia o buffer de spans no encerramento (o Nest também trata o SIGTERM).
  process.on('SIGTERM', () => {
    sdk.shutdown().catch((error: unknown) => diag.error('Falha ao encerrar o OpenTelemetry', error));
  });
}

const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
if (endpoint && process.env.OTEL_SDK_DISABLED !== 'true') {
  await startTracing(endpoint);
}
