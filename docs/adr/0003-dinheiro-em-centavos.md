# ADR 0003 — Dinheiro em centavos inteiros

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

Ponto flutuante binário não representa valores decimais com exatidão (`0.1 + 0.2 !== 0.3`). Num sistema financeiro, erro de arredondamento acumulado é dinheiro que aparece ou some.

## Decisão

- Todo valor é um **inteiro de centavos**: `BIGINT` no banco, `bigint` dentro do value object `Money` no domínio, e `amountCents` (número inteiro) no JSON da API.
- A API rejeita na validação: decimais (`10.5`), strings (`"100"`), zero, negativos e valores acima de `Number.MAX_SAFE_INTEGER`. Limites de negócio configuráveis: depósito até R$ 10.000,00 (`DEPOSIT_MAX_CENTS`) e transferência até R$ 50.000,00 (`TRANSFER_MAX_CENTS`); acima disso, 422 `amount-limit-exceeded`.
- Moeda única (BRL). A resposta da carteira já traz `currency: "BRL"`, para a evolução para várias moedas não quebrar o contrato.
- O frontend converte o texto digitado ("1.234,56") em centavos por manipulação de string, sem passar por `float`, e formata a exibição a partir dos centavos.

## Alternativas consideradas

- **`NUMERIC(19,4)` no banco.** É correto no banco, mas o JavaScript não tem tipo decimal nativo: seria preciso uma biblioteca (decimal.js) e conversões em toda a borda, sem ganho para uma moeda de dois decimais.
- **Valor como string decimal na API ("25.50").** É robusto para valores enormes, mas exige parse e validação de formato. Centavos inteiros são o padrão de mercado (a Stripe faz assim, em "unidades mínimas").
- **`float`/`double`.** Descartado pelo problema de exatidão.

## Consequências

- Não existe arredondamento em lugar nenhum do fluxo.
- Quem consome a API precisa lembrar que `2550` significa R$ 25,50. O nome do campo (`amountCents`) torna isso explícito.
