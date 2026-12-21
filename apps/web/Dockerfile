# syntax=docker/dockerfile:1

# ---------- Build: typecheck + bundle do Vite ----------
FROM node:25-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---------- Runtime: nginx sem root (porta 8080) servindo só os estáticos ----------
# Nada de Node em produção: a imagem final tem o nginx e o build, mais nada.
FROM nginxinc/nginx-unprivileged:1.31-alpine AS runtime
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
