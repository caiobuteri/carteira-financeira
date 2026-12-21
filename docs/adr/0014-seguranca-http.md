# ADR 0014 — Segurança da borda HTTP

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

Segurança é o primeiro critério da avaliação. Além de autenticação (ADR 0008) e proteção de dados (ADR 0009), a borda HTTP precisa resistir a abuso (força bruta, payloads grandes, campos inesperados), não vazar informação nos erros e não confiar no cliente para nada que envolva dinheiro.

## Decisão

### Autorização e entrada

- **O remetente sai sempre do JWT**, nunca do corpo. Os schemas são `strictObject`: um campo extra (como tentar mandar `senderId`) é rejeitado com 400. Isso fecha IDOR e mass assignment.
- Quem pede uma transação da qual não participa recebe **404**, não 403: a resposta não confirma que ela existe.
- Validação estrita com zod em corpo, query e parâmetros (UUIDs, limites, formatos), com mensagens em português.
- Corpo limitado a **16 KB** (na API e no nginx), que respondem 413 em Problem Details.

### Abuso

- **Rate limit** (`@nestjs/throttler`) por IP e rota, em janela de 1 minuto: 120 requisições no geral e **10 nas rotas sensíveis** (login, cadastro e renovação de sessão). O excesso recebe 429 com `Retry-After`.
- Atrás do nginx, a API confia em **um** salto de proxy (`TRUST_PROXY=1`): o IP considerado é o que o nginx viu, e um `X-Forwarded-For` forjado pelo cliente não engana o limite.
- Alertas de segurança no Prometheus: reuso de refresh token e volume anormal de credenciais inválidas.

### Respostas

- Erros em **Problem Details (RFC 9457)**, com `code` estável para o cliente decidir o que fazer, `title`/`detail` em português, `requestId` e `traceId` para o suporte. Nada de stack trace ou mensagem interna: erros inesperados viram um 500 genérico (e o detalhe vai só para o log).
- **helmet**: CSP restritiva, `X-Content-Type-Options`, `frame-ancestors`, `Referrer-Policy` e remoção do `X-Powered-By`. HSTS e `upgrade-insecure-requests` só com `ENFORCE_HTTPS=true`, para não quebrar o desenvolvimento local em HTTP.
- **CORS** só para as origens configuradas (`CORS_ORIGINS`), com credenciais. No Docker, o frontend fala com a API pela mesma origem (proxy do nginx), então o CORS nem entra em jogo no navegador.

### Infraestrutura

- Configuração validada no boot; segredos obrigatórios no compose (`${VAR:?}`): a stack não sobe com segredo vazio.
- Containers sem root; portas publicadas só em `127.0.0.1`; a porta de métricas não é publicada; o Swagger pode ser desligado (`SWAGGER_ENABLED=false`).
- Os segredos do `.env.example` são **só de desenvolvimento**; em produção viriam de um secret manager.
- CI com permissões mínimas, actions fixadas por SHA e Dependabot.

### CSRF

O cookie de refresh é `SameSite=Strict` e restrito a `/api/v1/auth`. Um site de terceiros não consegue enviá-lo, e mesmo que conseguisse não leria a resposta (CORS). As demais rotas exigem `Authorization: Bearer`, que o navegador não envia sozinho. Por isso não há token anti-CSRF.

## Alternativas consideradas

- **Rate limit no Redis.** Com várias réplicas da API, o contador em memória deixa de ser global. É o próximo passo para escalar; com uma réplica, a memória basta.
- **Bloqueio de conta após N tentativas.** Permite que um atacante bloqueie a conta de outra pessoa (DoS). O rate limit por IP com alerta é o meio-termo escolhido; CAPTCHA progressivo seria a evolução.
- **WAF ou API gateway.** Em produção, sim; aqui o nginx faz o papel de borda.

## Consequências

- A API é segura por padrão: uma rota nova sem `@Public()` exige autenticação (guard global), e um campo novo no corpo precisa ser declarado no schema.
- O rate limit em memória precisa de um storage compartilhado antes de escalar horizontalmente.
- **Enumeração pela transferência:** quem está autenticado e transfere para um e-mail ou CPF sem conta recebe 422 `recipient-not-found`, e com isso descobre se a chave existe. É o mesmo que acontece numa consulta de chave Pix, que ainda mostra o nome do recebedor. Hoje a mitigação é exigir login e limitar a taxa; em produção entrariam um limite próprio de consultas por usuário e a detecção de varredura.
