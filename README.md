# StrataTriage

An AI-assisted workspace for support agents. When incoming tickets pile up (for example during an outage), reading, classifying and replying to each one by hand becomes the bottleneck. StrataTriage takes a raw ticket, streams back a short summary with structured metadata (urgency, category, sentiment, affected components), and prepares a draft reply. The agent reviews and edits the draft and explicitly confirms it. Nothing is ever sent automatically.

> Status: work in progress. The web workspace runs end to end against an in-browser fake transport (see ADR-006 in `docs/DECISIONS.md`). The API skeleton (`GET /api/health`), the Docker setup and the AI triage core (prompt, recorded mock model, validation with a feedback retry, sanity warnings, typed errors) and a golden-set eval runner are in place. The HTTP triage endpoints are coming next.

## Quick start with Docker (no Node.js needed)

```bash
docker compose up --build
```

- Web app: http://localhost:8080
- API through the same origin: `curl http://localhost:8080/api/health`

Run the checks in a container:

```bash
docker compose run --rm test     # typecheck + lint + tests
docker compose run --rm eval     # golden-set evals, prints a scorecard
```

Hot reload in containers (source is bind-mounted, works on Windows and macOS hosts too):

```bash
docker compose -f docker-compose.dev.yml up --build
# web http://localhost:5173 · api http://localhost:3000
# ports busy? API_PORT=3001 WEB_PORT=5174 docker compose -f docker-compose.dev.yml up
```

## Local development

Prerequisites: Node.js 22+ (developed on Node 24, see `.nvmrc`) and npm 10+.

```bash
npm install
cp .env.example .env   # optional: every value has a default
npm run dev            # api on :3000, web on http://localhost:5173 (proxies /api)
```

## Scripts (run from the repo root)

| Command             | What it does                                  |
| ------------------- | --------------------------------------------- |
| `npm run dev`       | API (tsx watch) and web (Vite) together       |
| `npm run dev:api`   | API only, on `PORT` (default 3000)            |
| `npm run dev:web`   | Web only, on 5173                             |
| `npm start`         | Run the API without watching                  |
| `npm test`          | Run every workspace's tests (Vitest)          |
| `npm run eval`      | Golden-set evals with a safety-gated scorecard |
| `npm run typecheck` | TypeScript type check                         |
| `npm run lint`      | ESLint over the whole repo                    |
| `npm run build`     | Production build of the web app               |

## Configuration

The API validates its environment at startup and exits with a list of every invalid variable. See `.env.example`.

| Variable                      | Default   | Meaning                                                 |
| ----------------------------- | --------- | ------------------------------------------------------- |
| `PORT`                        | `3000`    | API port                                                |
| `HOST`                        | `0.0.0.0` | API bind address                                        |
| `LOG_LEVEL`                   | `info`    | `fatal` … `trace`, or `silent`                          |
| `LLM_PROVIDER`                | `mock`    | `mock` replays recorded model responses; no key needed  |
| `MOCK_CHUNK_DELAY_MS`         | `30`      | Delay between streamed chunks of the mock model         |
| `LLM_TIMEOUT_MS`              | `15000`   | Timeout for one model call                              |
| `LLM_MAX_RETRIES`             | `2`       | Retries for transient model errors (429 / 5xx / timeout) |
| `REVIEW_CONFIDENCE_THRESHOLD` | `0.6`     | Below this confidence a ticket needs human review       |

## API

| Method | Path          | Response                                                        |
| ------ | ------------- | --------------------------------------------------------------- |
| GET    | `/api/health` | `200 {"status":"ok","provider":"mock","model":"mock-recorded","promptVersion":"triage-v1"}` |

Every response carries an `x-request-id` header (reused from the caller if sent). The same id appears on the API's log lines as `reqId`. Unknown routes return `404` with the shared error shape `{code, message, retryable}`.

## Evals

`npm run eval` sends the golden set (`apps/api/evals/golden.json`: 11 realistic tickets plus 3 failure-path cases) through the same triage pipeline the server uses. It prints a Markdown scorecard: label accuracy, required components found, how many wrong answers were routed to human review, p50/p95 latency, tokens and cost.

The run exits with code 1 when the safety gate fails. The gate fails when a ticket gets no validated result, when a failure-path case does not end as designed (fenced JSON accepted, invalid JSON recovered by the feedback retry, typed `LLM_INVALID_OUTPUT`), when the prompt-injection warning is missing, or when a wrong answer is **not** sent to human review. Accuracy is reported but not gated.

With the default mock provider the evals check the pipeline, not a model. Only the sample tickets have recordings, so every other ticket gets the honest low-confidence fallback. Accuracy is therefore low by design. The number that matters is "unflagged errors: 0". A real provider (planned) will be measured with the same command.

## Repository layout

```
apps/api/          Fastify API (TypeScript run directly with tsx)
apps/web/          React + Vite + Tailwind + shadcn/ui front end
packages/shared/   Zod schemas and types shared by web and API (ticket, stream events, error codes)
docker/            nginx config for the prod-like web container
docs/DECISIONS.md  Architecture decision records
docs/AI-NOTES.md   Notes on how AI tooling was used
```
