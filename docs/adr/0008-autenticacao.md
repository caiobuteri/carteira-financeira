# ADR 0008 — JWT de curta duração com refresh token rotativo

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

O cadastro e a autenticação são requisitos, e "segurança" é critério de avaliação. Precisamos de sessões que expirem rápido se o token vazar, que possam ser revogadas e que não exponham credenciais ao JavaScript da página.

## Decisão

### Cadastro e senha

- Nome, e-mail, CPF e senha. Senha com no mínimo 8 e no máximo 128 caracteres, **sem regras de composição** (recomendação do NIST SP 800-63B: comprimento importa mais que símbolos; o máximo evita DoS no hash).
- Hash com **argon2id** nos parâmetros mínimos da OWASP (19 MiB, 2 iterações, paralelismo 1).

### Login

- Erro genérico ("E-mail ou senha incorretos.") para e-mail inexistente e para senha errada.
- Quando o e-mail não existe, o servidor **verifica a senha contra um hash fictício**: o tempo de resposta é o mesmo, e não dá para descobrir quais e-mails têm conta medindo a latência.
- Rate limit estrito (10 por minuto por IP) em login, cadastro e renovação de sessão.

### Access token

- **JWT HS256 de 15 minutos**, só com `sub`, `jti`, `iss`, `aud`, `iat` e `exp`. Nenhum dado pessoal, porque o JWT é assinado, não cifrado.
- Na verificação, algoritmo, emissor e audiência são **fixados**. Os testes E2E tentam forjar tokens (outra chave, `alg: none`, expirado, outra audiência, outro emissor) e todos recebem 401.

### Refresh token

- **Opaco**, com 256 bits aleatórios. O banco guarda só o **SHA-256** do token.
- Vai num cookie `httpOnly`, `SameSite=Strict`, `Path=/api/v1/auth` e `Secure` em produção: o JavaScript não lê, e o navegador só o envia para as rotas de autenticação.
- **Rotação a cada uso**: cada renovação invalida o token anterior e emite outro da mesma "família" (nascida no login).
- **Detecção de reuso**: apresentar um token que já foi trocado indica roubo (o atacante ou a vítima está usando uma cópia). A família inteira é revogada, o evento é logado (`refresh_token_reuse`) e um alerta do Prometheus dispara.
- Validade de 7 dias (`REFRESH_TOKEN_TTL_DAYS`). O logout revoga o token e apaga o cookie (é idempotente).

### No frontend

O access token fica **só em memória** (some ao fechar a aba; um XSS não o encontra em `localStorage`). Ao recarregar, a sessão volta pelo cookie. As renovações são serializadas (ADR 0015).

## Alternativas consideradas

- **Sessão no servidor (cookie com id de sessão).** A revogação é imediata, mas cada requisição consulta a sessão. É uma alternativa legítima; o par JWT + refresh mostra o fluxo mais pedido em APIs e mantém o access token sem estado.
- **JWT de longa duração sem refresh.** Não há como revogar; um token vazado vale por dias.
- **Tokens em `localStorage`.** Qualquer XSS os exfiltra.
- **Provedor de identidade (Keycloak, Auth0).** É o caminho em produção com SSO e MFA; para o teste, esconderia justamente o que está sendo avaliado.
- **Janela de tolerância na rotação** (aceitar o token anterior por alguns segundos). Evita logout quando a resposta da renovação se perde na rede, mas enfraquece a detecção de roubo.

## Consequências

- **Trade-off assumido:** se a resposta de uma renovação se perder (queda de rede), a próxima tentativa usa o token antigo, é tratada como reuso, e o usuário precisa logar de novo. Preferimos a detecção estrita; o frontend evita causar o problema sozinho, porque nunca faz duas renovações ao mesmo tempo.
- Revogar a família não invalida access tokens já emitidos: eles valem até expirar (no máximo 15 minutos). Se for necessário, o próximo passo é uma lista de bloqueio por `jti`.
- Fora do escopo: verificação de e-mail, recuperação de senha, MFA e bloqueio de conta por tentativas (hoje há rate limit + alerta de força bruta).
