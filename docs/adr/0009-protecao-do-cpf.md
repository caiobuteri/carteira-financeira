# ADR 0009 — CPF cifrado com blind index

- **Status:** aceita
- **Data:** 2026-12-17

## Contexto

O CPF identifica a pessoa e serve de "chave Pix" para receber transferências. É dado pessoal (LGPD): um vazamento do banco não pode entregar a lista de CPFs em claro. Ao mesmo tempo, o sistema precisa **buscar por CPF** (transferência) e **garantir unicidade** (cadastro).

## Decisão

- **`cpf_encrypted`**: o CPF cifrado com **AES-256-GCM** (cifragem autenticada), IV aleatório de 96 bits por registro, no formato versionado `v1.iv.tag.ciphertext`. O prefixo de versão permite rotacionar a chave no futuro sem ambiguidade.
- **`cpf_hash`**: um **blind index**, o HMAC-SHA256 do CPF normalizado (só dígitos), com uma **chave diferente** da de cifragem. Tem índice único: serve para a busca e para a unicidade, sem decifrar nada.
- As duas chaves vêm do ambiente (`CPF_ENCRYPTION_KEY`, `CPF_HMAC_KEY`), validadas no boot. Em produção viriam de um secret manager ou KMS.
- A API **nunca devolve o CPF inteiro**: o perfil mostra `***.982.247-**`.
- Os logs mascaram CPF, senhas, tokens e cookies (redaction do Pino).
- O CPF é validado pelos dígitos verificadores na borda (e no frontend, como conveniência).

## Alternativas consideradas

- **CPF em claro.** Descartado: um dump do banco exporia todos os CPFs.
- **Só o hash SHA-256 do CPF.** Existem só 10⁹ CPFs possíveis: dá para calcular todos os hashes em minutos e reverter a tabela inteira. O HMAC com chave secreta impede isso sem a chave.
- **`pgcrypto` no banco.** A chave passaria a trafegar nas queries e poderia aparecer em logs do banco. Cifrar na aplicação mantém a chave fora do banco.
- **Cofre de tokenização (Vault Transit, KMS).** É o ideal em produção, com rotação gerenciada e auditoria de acesso; para o teste seria infraestrutura demais. O desenho atual migra para ele trocando só o `CpfProtector`.

## Consequências

- Um vazamento do banco sem as chaves não revela CPFs.
- A busca por CPF continua O(1) pelo índice do blind index.
- **Limitação conhecida:** o e-mail fica em claro, porque é a chave de login e aparece para o próprio usuário. A mesma técnica poderia ser aplicada se o requisito mudar.
- Rotacionar a chave HMAC exige recalcular todos os `cpf_hash`, o que pede uma migração planejada. A chave de cifragem rotaciona pelo prefixo de versão.
