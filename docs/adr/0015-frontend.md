# ADR 0015 — Frontend React servido pelo nginx na mesma origem

- **Status:** aceita
- **Data:** 2026-12-18

## Contexto

O foco do teste é o backend, mas uma interface simples torna a demonstração mais clara e mostra como um cliente deve consumir a API corretamente: sessão, idempotência e dinheiro sem ponto flutuante.

## Decisão

### Stack

- **React 19 + Vite 8 + React Router 8**, em TypeScript estrito. A mesma toolchain da API: oxlint com regras de tipo, Prettier e Vitest.
- Sem biblioteca de estado nem kit de UI: um `AuthProvider` (Context), hooks pequenos de dados (`useResource`, `useCursorList`) e CSS próprio com variáveis (tema claro e escuro automático).

### Entrega

- Build estático servido por **nginx sem root** (`nginx-unprivileged`), que também faz **proxy de `/api` para a API**. Página e API na mesma origem: o cookie `SameSite=Strict` funciona sem CORS.
- Cabeçalhos de segurança em todas as respostas: **CSP `default-src 'self'`** (sem script inline nem CDN), `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` e COOP/CORP.
- Assets com hash no nome ficam em cache por um ano (`immutable`); o `index.html` vai com `no-cache`, para um deploy novo valer na hora.
- O nginx gera o `X-Request-Id` na borda (correlação com os logs da API), repassa o IP real para o rate limit e responde 413 em Problem Details, no mesmo formato da API.

### Sessão

- O access token fica **só em memória**. Ao recarregar, o app chama `/auth/refresh` e o cookie traz a sessão de volta.
- Num 401, o cliente renova a sessão e repete a requisição **uma vez**. As renovações são **serializadas**: chamadas concorrentes dividem a mesma promessa, e abas diferentes passam por um lock da **Web Locks API**. Sem isso, duas renovações com o mesmo cookie disparariam a detecção de reuso (ADR 0008) e derrubariam o próprio usuário.
- Só um 401 na renovação encerra a sessão; um 429 ou um 5xx é tratado como falha passageira.
- O logout numa aba encerra as outras (`BroadcastChannel`). Se o servidor não confirmar o logout, a sessão continua e o erro aparece: fingir que saiu deixaria um cookie válido no navegador.

### Dinheiro

- O valor digitado ("1.234,56") vira centavos por manipulação de string, sem `float`. "10.50" é recusado de propósito, porque seria ambíguo com o ponto de milhar.
- **Uma Idempotency-Key por intenção**: a mesma chave enquanto os dados não mudam (duplo clique, nova tentativa depois de um timeout) e uma nova depois do sucesso.
- A transferência tem um passo de **conferência** antes do envio. Se a resposta for inconclusiva (rede caiu, 5xx), a tela continua na confirmação: tentar de novo reaproveita a chave, e o servidor devolve o resultado original se a primeira tentativa tiver passado.
- A validação no cliente (CPF, saldo, formato) é só conveniência; a API valida tudo de novo.

## Alternativas consideradas

- **Next.js / SSR.** Nada aqui precisa de renderização no servidor ou SEO, e seria mais um servidor Node para operar.
- **Token em `localStorage`.** Qualquer XSS o exfiltra.
- **TanStack Query.** É excelente para cache e revalidação; num app deste tamanho, dois hooks de 50 linhas resolvem e ficam visíveis na revisão.
- **Kit de componentes (MUI, Chakra).** Aceleraria a interface, mas aumentaria o bundle e esconderia a acessibilidade, que aqui é feita à mão (labels ligados, `aria-invalid`, `aria-describedby`, foco visível, skip link).

## Consequências

- O frontend não tem nada de sensível: nenhum segredo, nenhum token persistido.
- Em desenvolvimento, o Vite faz o papel do nginx (proxy de `/api`), e o comportamento de cookies é o mesmo.
- Sem testes de componente nem E2E de navegador: a lógica está isolada em módulos com testes unitários, e o fluxo completo foi verificado manualmente. Playwright seria o próximo passo.
