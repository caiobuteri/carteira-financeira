# syntax=docker/dockerfile:1

# ---------- Base ----------
FROM node:25-slim AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

# ---------- Dependências (inclui as de desenvolvimento: build e migrations precisam delas) ----------
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ---------- Build: gera o cliente Prisma, compila e remove dependências de dev ----------
# --omit=optional: o @prisma/client declara o CLI `prisma` e o `typescript` como peers opcionais,
# e o lockfile os marca como "devOptional". Sem esse flag, o CLI inteiro (Studio, PGlite...)
# iria para a imagem de produção (~300 MB a mais).
FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev --omit=optional

# ---------- Migrations: job one-off executado antes da API subir ----------
FROM deps AS migrate
COPY prisma ./prisma
COPY prisma.config.ts ./
CMD ["npx", "prisma", "migrate", "deploy"]

# ---------- Runtime: só o necessário para rodar, sem root ----------
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
# 3000: API pública; 9464: métricas (rede interna, para o Prometheus).
EXPOSE 3000 9464
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health/live').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
# --import carrega o OpenTelemetry antes da aplicação (sem OTEL_EXPORTER_OTLP_ENDPOINT, não faz nada).
# O worker usa a mesma imagem trocando dist/main.js por dist/worker.js.
CMD ["node", "--import", "./dist/observability/tracing/instrumentation.js", "dist/main.js"]
