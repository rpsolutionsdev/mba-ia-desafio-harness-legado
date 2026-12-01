# AGENTS.md — Balcão

Índice de entrada para agentes de código neste repositório.

## Comandos essenciais (executar na raiz)

- Subir ambiente isolado (Postgres, migrations, seed, API, worker, front e git hook): `npm run up`
- Derrubar apenas esta cópia/worktree: `npm run down`
- Rodar todos os gates (G1–G12): `npm run gates`
- Rodar apenas tipo e lint (mesmo do pre-commit): `npm run gates:hook`
- Rodar testes unitários da API: `npm --prefix api test`
- Validar gates com o kit oficial (com `git status` limpo): `bash kit-gates/verificar.sh . "npm run gates"`

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Arquitetura e regras de camada

- `api/src/http/`: rotas Express, middlewares e mapeamento de erros. Proibido importar `@prisma/client` ou `api/src/repositories/` (G4).
- `api/src/services/`: regras de negócio puras. Proibido importar `express`, `multer` ou `api/src/http/`, inclusive `import type` (G6).
- `api/src/repositories/`: acesso ao banco via Prisma.
- `api/src/domain/`: tipos e erros de domínio compartilhados na API.
- `api/src/integrations/`: integrações externas. Apenas esta pasta pode importar `openai` (G7). IA roda em `AI_MODE=fake` por padrão.
- `api/src/config/` e `web/src/config/`: únicos locais permitidos para `process.env`, `import.meta.env` (G5) e URLs/caminhos padrão (G11).
- `api/src/jobs/triage-worker.ts`: processo separado de triagem em segundo plano.
- `web/src/`: front React + Vite. Proibido importar qualquer arquivo de `api/`, inclusive `import type` (G8).
- Sem ciclos de importação (G9), código/export/dependência morta (G10), `any` ou warnings de lint (G2), erros de tipo (G1) ou comentários de supressão (G12).
- Não altere contratos HTTP nem renomeie pastas fixas. Use `npm ci` ao instalar dependências.

## Onde estão os detalhes

- Guia completo, decisões e regras próprias: `README.md`
- Orquestrador de gates: `scripts/gates.mjs`
- Configs de gates: `eslint.config.mjs`, `.dependency-cruiser.cjs`, `knip.json`
- Scripts de ambiente: `scripts/env-up.mjs`, `scripts/env-down.mjs`
- Hook de pre-commit: `.githooks/pre-commit`
- Exemplos de violação (G11 e G12): `docs/regras-proprias/`
- Registro de incidentes: `docs/incidentes.md`
