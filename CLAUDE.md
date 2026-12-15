# CLAUDE.md

Guidance for AI coding assistants working in this repository.

## What this is

StrataTriage: an AI-assisted support-ticket triage workspace. An agent submits a ticket, watches a summary and structured metadata stream in, edits a drafted reply and explicitly confirms it. Nothing is sent automatically.

## Layout

- `packages/shared`: Zod schemas and types (ticket, stream events, error codes, health). **Single source of truth for the API contract.** Exports TypeScript source; there is no build step.
- `apps/api`: Fastify API. `buildApp(deps)` in `app.ts` (no `listen`, used by tests); `server.ts` loads config and listens; `config.ts` validates env with Zod and fails fast.
- `apps/web`: Vite + React 19 + Tailwind v4 + shadcn/ui. The UI depends only on the `TriageApi` interface (`src/api/triage-api.ts`).
- `docs/DECISIONS.md`: ADRs (context → decision → trade-off). Add one for every notable choice.
- `docs/AI-NOTES.md`: log of what AI generated, what was changed, what was verified.

## Commands (repo root)

```bash
npm install
npm run dev          # api :3000 + web :5173 (Vite proxies /api)
npm test             # all workspaces (Vitest)
npm run typecheck
npm run lint
npm run eval         # golden-set evals (apps/api/evals); exit 1 if the safety gate fails
docker compose up --build              # prod-like: http://localhost:8080
docker compose run --rm test           # typecheck + lint + tests in a container
docker compose run --rm eval           # evals in a container
docker compose -f docker-compose.dev.yml up --build   # hot reload in containers
```

## Rules

- **Contract first.** Change a request, response or event shape in `packages/shared` first, then in the API and the web app.
- **Typed errors only.** Every client-visible failure is an `ApiErrorBody` with an `ErrorCode`. Raw SDK or stack-trace errors never reach the client.
- **Validate at the boundary.** Route handlers call `schema.safeParse()` explicitly. Model output is parsed and validated with Zod before use, and is never trusted as-is.
- **The mock model takes the same path as a real model.** It returns raw text through the AI SDK provider interface. Parsing, validation, retries and sanity checks live in the triage layer and run identically for every provider. Do not put "intelligence" in the mock.
- **Inject dependencies** through `buildApp(deps)` (config, model, store). Tests use `app.inject()`, not a live port (the one exception is the client-disconnect test, which needs a real socket).
- **No secrets or PII in logs.** Log metadata (request id, provider, model, latency, tokens, outcome), never raw ticket bodies or emails.
- **Evals gate safety, not accuracy.** Golden labels are what a careful human agent would choose. Never edit them, or the mock, to make a run pass. Add a case to `apps/api/evals/golden.json` for every new failure mode.
- TypeScript is pinned to `~6.0.3` (typescript-eslint does not support TS 7 yet).
- Commits are made by the maintainer. Do not commit or push.
