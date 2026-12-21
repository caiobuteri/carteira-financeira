# Registro de decisões de arquitetura (ADRs)

Cada ADR registra uma decisão: o contexto, o que foi decidido, as alternativas consideradas e as consequências (inclusive as ruins). O objetivo é que quem chega ao projeto entenda **por que** o código é como é, e não só **o que** ele faz.

| #    | Decisão                                                                                   |
| ---- | ----------------------------------------------------------------------------------------- |
| 0001 | [Monólito modular com arquitetura hexagonal pragmática](0001-arquitetura.md)              |
| 0002 | [PostgreSQL com Prisma 7](0002-postgresql-e-prisma.md)                                    |
| 0003 | [Dinheiro em centavos inteiros](0003-dinheiro-em-centavos.md)                             |
| 0004 | [Ledger em partida dobrada com saldo materializado](0004-ledger-partida-dobrada.md)       |
| 0005 | [Concorrência com lock pessimista em ordem fixa](0005-concorrencia.md)                    |
| 0006 | [Estorno como transação compensatória](0006-estorno.md)                                   |
| 0007 | [Idempotency-Key obrigatória, gravada na mesma transação](0007-idempotencia.md)           |
| 0008 | [JWT de curta duração com refresh token rotativo](0008-autenticacao.md)                   |
| 0009 | [CPF cifrado com blind index](0009-protecao-do-cpf.md)                                    |
| 0010 | [Transactional outbox, RabbitMQ e consumidor idempotente](0010-outbox-e-mensageria.md)    |
| 0011 | [Observabilidade: logs, métricas e traces](0011-observabilidade.md)                       |
| 0012 | [Estratégia de testes com Testcontainers](0012-testes.md)                                 |
| 0013 | [Ferramentas, versões e pacotes que ficaram de fora](0013-ferramentas.md)                 |
| 0014 | [Segurança da borda HTTP](0014-seguranca-http.md)                                         |
| 0015 | [Frontend React servido pelo nginx na mesma origem](0015-frontend.md)                     |
| 0016 | [Tarefas periódicas sem @nestjs/schedule](0016-tarefas-periodicas.md)                     |

Formato: contexto → decisão → alternativas → consequências. Status de todas: **aceita**.
