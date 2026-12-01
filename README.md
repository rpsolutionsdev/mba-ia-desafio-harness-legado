# Balcão

Central de chamados com triagem assíncrona por IA (modo fake por padrão), atendimento por fila e painel de estatísticas.

- `api/`: API em Express + Prisma + Postgres e worker de triagem.
- `web/`: front em React + Vite.
- `blackbox/`: suíte caixa-preta da API.
- `scripts/`: automação do ambiente isolado e orquestrador de gates.

## Como rodar

### Pré-requisitos

- Node.js LTS (22+)
- Docker com `docker compose`
- Git

### Comandos principais (na raiz do repositório)

- **Subir o Balcão inteiro (a partir de um clone limpo):**
  ```bash
  npm run up
  ```
  Instala dependências com `npm ci`, gera o Prisma Client, ativa o hook de pre-commit (`.githooks`), sobe um Postgres isolado para esta cópia, aplica migrations, executa a seed idempotente e inicia API, worker de triagem e front em segundo plano. Pode ser executado novamente sem derrubar antes.

  Ao finalizar, o comando informa:
  - Endereço da **API** (ex.: `http://localhost:4000`)
  - Endereço do **Front** (ex.: `http://localhost:5173`)
  - Conexão, nome e porta do **Banco** da cópia (ex.: `balcao_<slug>_<hash>`)
  - Caminho da pasta de **Anexos** da cópia (`.balcao/uploads`)

- **Derrubar apenas esta cópia (sem afetar outras worktrees):**
  ```bash
  npm run down
  ```

- **Rodar todos os gates (G1–G12):**
  ```bash
  npm run gates
  ```

- **Rodar o kit oficial de verificação dos gates (com `git status` limpo):**
  ```bash
  bash kit-gates/verificar.sh . "npm run gates"
  ```

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Gates

O comando `npm run gates` executa todas as verificações sem parar na primeira falha, imprime uma linha por violação no formato `<ID> <arquivo>` (incluindo o nome do pacote para dependência sem uso) e sai com código diferente de zero se qualquer regra falhar.

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | TypeScript (`tsc --noEmit`) |
| G2 | Lint sem erro nem warning em `api/` e `web/` (inclui variáveis/imports sem uso e `any` explícito) | ESLint (`typescript-eslint`, `--max-warnings 0`) |
| G3 | Testes unitários da API (`api/src/**/*.test.ts`) passam | Vitest (`--reporter=json`) |
| G4 | Nada em `api/src/http/` importa `@prisma/client` nem `api/src/repositories/` | dependency-cruiser |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | ESLint (`no-restricted-syntax` AST) |
| G6 | Nada em `api/src/services/` importa `express`, `multer` ou `api/src/http/` (inclusive `import type`) | dependency-cruiser (`tsPreCompilationDeps: true`) |
| G7 | Pacote `openai` só é importado em `api/src/integrations/` | dependency-cruiser |
| G8 | Nada em `web/` importa arquivos de `api/` (inclusive `import type`) | dependency-cruiser (`tsPreCompilationDeps: true`) |
| G9 | Sem importações circulares em `api/src/` nem `web/src/` | dependency-cruiser |
| G10 | Sem arquivo sem uso, export sem uso (inclui tipos) ou dependência declarada sem uso em `api/` e `web/` | Knip |
| G11 | *(Própria)* Sem URLs locais fixas (`localhost:<porta>`, `127.0.0.1:<porta>`) nem `/tmp/balcao` fora de `config/` | Scanner em `scripts/gates.mjs` |
| G12 | *(Própria)* Sem diretivas de supressão (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`) em `api/src/` e `web/src/` | Scanner em `scripts/gates.mjs` |

### Motivação e teste das regras próprias

- **G11 (sem endereços/caminhos fixos fora de `config/`):** No legado, `http://localhost:5173`, `http://localhost:4000` e `/tmp/balcao/uploads` estavam espalhados no código e quebravam a execução simultânea de worktrees. A regra impede regressões mantendo todos os padrões exclusivamente em `api/src/config/` e `web/src/config/`.
  ```bash
  cp docs/regras-proprias/G11-endereco-fixo/arquivos/api/src/services/endereco-fixo.ts.modelo api/src/services/endereco-fixo.ts
  npm run gates
  rm api/src/services/endereco-fixo.ts
  ```
- **G12 (sem supressões de lint/typecheck):** Impede que agentes silenciem falhas de G1 ou G2 com comentários de supressão em vez de corrigir a causa.
  ```bash
  cp docs/regras-proprias/G12-supressao-proibida/arquivos/api/src/services/supressao.ts.modelo api/src/services/supressao.ts
  npm run gates
  rm api/src/services/supressao.ts
  ```

### Hook de pre-commit

O script `npm run up` configura `git config core.hooksPath .githooks`. O hook `.githooks/pre-commit` executa `npm run gates:hook` (`node scripts/gates.mjs --only=G1,G2`), bloqueando commits com erro de tipo ou de lint.

## Decisões

### Isolamento de cópias e worktrees

Cada cópia deriva um identificador estável a partir do caminho real da pasta (`<slug>_<hash6>`). Com ele, `scripts/env-up.mjs` sobe um projeto Docker Compose exclusivo (`balcao-<id>`) com banco próprio (`balcao_<id>`), seleciona portas TCP livres para Postgres, API e Vite, define `UPLOAD_DIR` dentro de `.balcao/uploads` da própria worktree, configura `CORS_ORIGIN` e `VITE_API_URL` apontando para as portas daquela cópia e grava PIDs/estado em `.balcao/state.json`. A seed usa `upsert` para os usuários e verifica existência dos chamados iniciais antes de criar, permitindo re-execuções idempotentes. `scripts/env-down.mjs` encerra apenas os processos e o container registrados no `state.json` daquela cópia.

### Correção das violações legadas

- **G4 e G7:** Extraídos `HealthRepository`, `HealthService`, `StatsService`, `SuggestReplyService` e `AuthService.getById`; rotas passaram a receber serviços via injeção de dependência a partir do composition root em `api/src/main.ts`, removendo imports diretos de Prisma, repositórios e `openai` da camada HTTP.
- **G5 e G11:** Todas as variáveis de ambiente foram centralizadas em `api/src/config/env.ts` (Zod) e `web/src/config/env.ts`.
- **G6:** Criado `AppError` em `api/src/domain/errors.ts` e o tipo `UploadedFile` em `api/src/domain/ticket.ts`, desacoplando `AttachmentService` e `TicketService` de `express`, `multer` e `api/src/http/errors.ts`.
- **G8:** Tipos de chamado usados pelo front foram declarados localmente em `web/src/api/tickets.ts`, eliminando imports cruzados de `api/`.
- **G9:** `formatTicketRef` foi movido para `api/src/domain/ticket.ts`, quebrando o ciclo entre `ticket-service.ts` e `notification-service.ts`.
- **G2 e G10:** Removidos todos os `any` explícitos, variáveis não usadas, código morto (`api/src/utils/legacy-sla.ts`, `formatCurrency`, `calculateSlaDeadline`, exports internos desnecessários) e dependências não utilizadas (`lodash` em `api/`, `axios` em `web/`).

### Documentação para agentes

O `CLAUDE.md` legado (114 linhas com comandos inexistentes como `npm run migrate`, caminhos falsos como `api/src/controllers/` e recomendações nocivas como usar `any` e `kill -9`) foi substituído por um ponteiro curto para o [`AGENTS.md`](AGENTS.md), que serve como índice enxuto (menos de 60 linhas) com comandos verificados, contas da seed, limites de camada e links para a documentação detalhada.

## Registro de incidentes

Os erros reais encontrados durante a implementação e as respectivas correções no harness estão documentados em [`docs/incidentes.md`](docs/incidentes.md).
