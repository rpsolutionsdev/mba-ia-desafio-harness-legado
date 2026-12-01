# Registro de Incidentes

Erros reais ocorridos durante a construção do harness do Balcão e a mudança correspondente no harness para impedir que se repitam.

## 1. `prisma generate` fora do diretório da API e tipos ausentes após `npm ci`

- **O que aconteceu:** Após instalar dependências com `npm ci`, o comando `npx --prefix api prisma generate` executado na raiz falhou com `Error: Could not find Prisma Schema` porque `npx --prefix` não muda o diretório de trabalho (`cwd`) para `api/`. Além disso, no npm 11, os scripts de `postinstall` do `@prisma/client` podem ser adiados, deixando `@prisma/client` sem tipos gerados e fazendo o gate G1 (`tsc`) falhar nos repositórios.
- **Mudança no harness:** O script de subida (`scripts/env-up.mjs`) passou a executar explicitamente o binário local `api/node_modules/.bin/prisma generate` com `cwd: api/` logo após garantir `node_modules`.
- **Commit:** `bc32038`

## 2. Artefato `.vitest/json/output.json` sujou o repositório e foi commitado

- **O que aconteceu:** Ao executar os gates pela primeira vez com `vitest run --reporter=json`, o Vitest 5 gravou o arquivo `api/.vitest/json/output.json` dentro do repositório. Como `.vitest` não estava no `.gitignore`, o arquivo foi incluído num commit (`git add api`) e deixaria o `git status` sujo a cada rodada de gates, fazendo o `kit-gates/verificar.sh` rejeitar a execução.
- **Mudança no harness:** Removido `api/.vitest/json/output.json` do índice Git e adicionado `.vitest` ao `.gitignore`.
- **Commit:** `ed97e3f`

## 3. Gate G3 falhou no `kit-gates` por falta do nome do arquivo no stdout do Vitest 5

- **O que aconteceu:** Na primeira bateria completa do `kit-gates/verificar.sh`, 18 de 19 violações foram barradas, mas `G03-teste-falhando` retornou `sem o arquivo`. No Vitest 5, `--reporter=json` sem `--outputFile` escreve o relatório em disco em vez de imprimir o JSON no stdout, impedindo `scripts/gates.mjs` de extrair o caminho do arquivo de teste que falhou.
- **Mudança no harness:** `scripts/gates.mjs` passou a invocar o Vitest com `--reporter=json --outputFile=<arquivo-temporario-em-os.tmpdir()>`, ler o JSON estruturado para reportar `G3 <arquivo>` e remover o temporário em bloco `finally` (sem criar arquivos dentro do repositório).
- **Commit:** `575c8bc`

## 4. Possível vazamento de variáveis do shell sobrepondo `--env-file=.env` entre worktrees

- **O que aconteceu:** Na revisão do `scripts/env-up.mjs`, identificou-se que os comandos `seed`, `api` e `worker` dependiam apenas de `--env-file=.env`. No Node.js, `--env-file` não sobrescreve variáveis já definidas em `process.env`; portanto, se o terminal já tivesse `DATABASE_URL`, `PORT` ou `UPLOAD_DIR` exportados, a worktree herdaria a configuração errada em vez da sua cópia isolada.
- **Mudança no harness:** `scripts/env-up.mjs` passou a montar um objeto `apiRuntimeEnv` com todas as variáveis da cópia e injetá-lo explicitamente no `env` dos processos filhos (`prisma migrate deploy`, `seed`, `api` e `worker`).
- **Commit:** `1a15446`
