# StrataTriage

An AI-assisted workspace for support agents. When incoming tickets pile up (for example during an outage), reading, classifying and replying to each one by hand becomes the bottleneck. StrataTriage takes a raw ticket, streams back a short summary with structured metadata (urgency, category, sentiment, affected components), and prepares a draft reply. The agent reviews and edits the draft and explicitly confirms it. Nothing is ever sent automatically.

> Status: work in progress. The web workspace runs end to end against the Fastify API: SSE triage stream, an in-memory ticket store and an explicit confirm. The default model is a recorded mock (no API key needed), and a golden-set eval runner gates safety. A real model provider and the final README pass are still to come.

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

| Method | Path                       | Response |
| ------ | -------------------------- | -------- |
| GET    | `/api/health`              | `200 {"status":"ok","provider":"mock","model":"mock-recorded","promptVersion":"triage-v1"}` |
| POST   | `/api/tickets/triage`      | `200 text/event-stream`: `ticket` → `metadata` → `summary_delta`* → `draft_delta`* → `done`, or a final `error` event. Invalid input: `400` JSON before any stream |
| GET    | `/api/tickets`             | `200 {"tickets":[…]}`, newest first |
| GET    | `/api/tickets/:id`         | `200` ticket, or `404 NOT_FOUND` |
| POST   | `/api/tickets/:id/confirm` | `{"finalResponse":"…"}` → `200` confirmed ticket. `404` unknown id, `409 INVALID_STATE` unless the ticket is `ready_for_review`, `400` empty reply. Nothing is sent to the customer |

Request and event shapes are the Zod schemas in `packages/shared`. Every failure, including malformed JSON, unknown routes, a body over 1 MB and an unreachable API (answered by nginx), uses the shared error shape `{code, message, retryable}`. Only a URL that nginx cannot parse at all (e.g. `%ZZ`) gets its plain 400 page. Every response carries an `x-request-id` header (reused from the caller if sent, e.g. by nginx), and the same id is on the API's log lines (`reqId`, and `requestId` on `model_call` records). A client that disconnects mid-stream stops the model calls, and the ticket is stored as failed with `CANCELLED`.

Try it with the Docker stack running (`curl -N` prints events as they arrive):

```bash
curl -N -X POST http://localhost:8080/api/tickets/triage -H "Content-Type: application/json" \
  -d '{"subject":"API returning 500 for all requests","body":"Since about 10:00 UTC every call to your REST API returns HTTP 500."}'
# add [simulate:timeout|ratelimit|error|invalid|invalid-always|fenced] to the body to exercise a failure path
curl http://localhost:8080/api/tickets
curl -X POST http://localhost:8080/api/tickets/<id>/confirm -H "Content-Type: application/json" -d '{"finalResponse":"Hi, we are on it."}'
```

## Evals

`npm run eval` sends the golden set (`apps/api/evals/golden.json`: 12 realistic tickets plus 3 failure-path cases) through the same triage pipeline the server uses. It prints a Markdown scorecard: label accuracy, required components found, how many wrong answers were routed to human review, p50/p95 latency, tokens and cost.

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
