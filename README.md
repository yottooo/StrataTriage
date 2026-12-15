# StrataTriage

An AI-assisted workspace for support agents. When incoming tickets pile up (for example during an outage), reading, classifying and replying to each one by hand becomes the bottleneck. StrataTriage takes a raw ticket, streams back a short summary with structured metadata (urgency, category, sentiment, affected components), and prepares a draft reply. The agent reviews and edits the draft and explicitly confirms it. Nothing is ever sent automatically.

It is a React web app and a Fastify API connected by a Server-Sent Events stream. The model layer runs on the Vercel AI SDK. By default it uses a scripted mock model, so everything runs with **no API key**. A real model (Groq) can be switched on with two environment variables. A golden-set eval runner measures whether wrong answers are routed to a human, and fails the run when one is not.

- [Quick start](#quick-start)
- [A two-minute tour](#a-two-minute-tour)
- [Architecture](#architecture)
- [The AI layer](#the-ai-layer)
- [Testing](#testing) · [Evals](#evals)
- [Configuration](#configuration) · [API](#api) · [Scripts](#scripts-run-from-the-repo-root)
- [Known limitations](#known-limitations) · [Trade-offs](#trade-offs) · [What I'd do with more time](#what-id-do-with-more-time)
- [How AI assisted](#how-ai-assisted)

## Quick start

```bash
git clone https://github.com/yottooo/StrataTriage.git
cd StrataTriage
```

Then pick one option. Options 1 and 2 use the mock model and need **no API key and no `.env` file**.

| Option | You need | Open |
| ------ | -------- | ---- |
| [1. Docker](#option-1-docker-recommended) (recommended) | Docker with Compose v2 | http://localhost:8080 |
| [2. Node.js](#option-2-nodejs) | Node.js 22+ and npm 10+ | http://localhost:5173 |
| [3. Real model](#option-3-a-real-model-groq) (optional) | Option 1 or 2, plus a free Groq key | same as above |

### Option 1: Docker (recommended)

```bash
docker compose up --build
```

Open http://localhost:8080. The badge in the header should read `mock · mock-scripted · triage-v1`. Port 8080 busy? Run `WEB_PORT=8081 docker compose up --build` and open http://localhost:8081 instead.

Run the tests (typecheck + lint + all tests): `docker compose run --rm test`

### Option 2: Node.js

```bash
npm install
npm run dev     # starts the API (:3000) and the web app (:5173) together
```

Open http://localhost:5173. The badge should read `mock · mock-scripted · triage-v1`.

Run the tests: `npm test`. To run the two parts separately, use `npm run dev:api` and `npm run dev:web` in two terminals.

### Option 3: a real model (Groq)

1. Create a free key at https://console.groq.com/keys.
2. Copy the example file: `cp .env.example .env`
3. Set these two values in `.env`:

   ```ini
   LLM_PROVIDER=groq
   GROQ_API_KEY=your_key_here
   ```

4. Start the app again with option 1 or 2. The badge should now start with `groq`.

The free tier has a per-minute limit. If you see `LLM_RATE_LIMITED`, wait a minute and press **Retry**. If Groq asks for a wait longer than the time left in `LLM_TIMEOUT_MS`, the same limit shows up as `LLM_TIMEOUT`. A wrong key or model id shows as `INTERNAL`; the API log has the provider's message. All settings are listed in [Configuration](#configuration).

<details>
<summary>More commands: evals, hot reload in Docker</summary>

```bash
npm run eval                     # golden-set evals, prints a scorecard
docker compose run --rm eval     # the same in a container

# hot reload in containers: web http://localhost:5173 · api http://localhost:3000
docker compose -f docker-compose.dev.yml up --build
# ports busy? API_PORT=3001 WEB_PORT=5174 docker compose -f docker-compose.dev.yml up
```

</details>

## A two-minute tour

1. Open the web app. The header badge shows the backend: `mock · mock-scripted · triage-v1` (provider · model · prompt version).
2. Click the **Outage** sample, then **Triage ticket**. The classification arrives first (urgency, category, sentiment, components, confidence). Then the summary and the draft reply stream in word by word.
3. Edit the draft and press **Confirm reply**. The ticket moves to **Confirmed** in the left-hand list. The confirmed text is stored, and nothing is sent.
4. Click **New ticket** and try **Vague** and **Prompt injection**. Both show a **Needs human review** banner. Vague has no scripted answer, so the mock returns its low-confidence fallback (40%); a real model is told to lower its confidence on vague tickets. Prompt injection is flagged because the ticket tries to give the AI instructions; that warning comes from a deterministic check, not from the model.
5. Try **Simulate timeout**, or press **Cancel** during any stream. You get a typed error with **Retry**, and any text that was cut off is marked **Incomplete**.

> **Writing your own ticket?** The mock does not understand tickets. It replays scripted answers for the sample tickets, and only when the subject, the message and the customer name are exactly a sample's. Any other or edited ticket gets the same cautious answer on purpose: medium / other, 40% confidence, **Needs human review**. To see your own tickets really classified, use [a real model](#option-3-a-real-model-groq).

The mock model can also fail on purpose, like a real model. Add a trigger anywhere in a ticket body (a real model ignores these):

| Trigger in the body          | What you see                          | What it proves |
| ---------------------------- | ------------------------------------- | -------------- |
| `[simulate:fenced]`          | Normal result                         | JSON wrapped in a ```` ```json ```` fence is still parsed |
| `[simulate:invalid]`         | Normal result                         | Invalid output fails Zod, and one retry with the errors fed back recovers |
| `[simulate:invalid-always]`  | `LLM_INVALID_OUTPUT` error            | Unvalidated output never reaches the agent |
| `[simulate:timeout]`         | `LLM_TIMEOUT` after `LLM_TIMEOUT_MS`  | The call is aborted with an `AbortSignal` and surfaces as a typed error |
| `[simulate:ratelimit]`       | `LLM_RATE_LIMITED` after retries      | 429s are retried with backoff, then reported |
| `[simulate:error]`           | Half a summary, then `LLM_UNAVAILABLE` | A stream that breaks after text has appeared is not retried: the partial text is kept and marked **Incomplete** |
| `[simulate:truncated]`       | Half a draft, then `LLM_INVALID_OUTPUT` | An answer cut off by a token limit cannot be confirmed as if it were complete |

## Architecture

```
 Browser (React 19 + Tailwind + shadcn/ui)
   │  TriageApi interface ── http-api.ts: fetch + ReadableStream, every SSE event validated with Zod
   │
   │  POST /api/tickets/triage  →  text/event-stream
   ▼
 nginx :8080 (Docker)  or  Vite proxy :5173 (dev)       proxy_buffering off, x-request-id kept
   │
   ▼
 Fastify API  buildApp({ config, triage, store })
   ├─ routes/        thin: safeParse(input) → service → write SSE frames
   ├─ lib/           sse.ts · http-errors.ts (→ ApiErrorBody) · redact.ts · model-call-logger.ts
   ├─ store/         TicketStore interface → InMemoryTicketStore
   └─ triage/        framework-agnostic: prompt · parse · sanity · triage-service (async generator)
        │
        ▼
      llm/model.ts   one switch: LLM_PROVIDER → AI SDK LanguageModel
        ├─ mock (default): MockLanguageModelV4 replaying scripted raw text, no key
        └─ groq: @ai-sdk/groq calling a real model (LLM_MODEL), needs GROQ_API_KEY

 packages/shared   Zod schemas + types for input, ticket, stream events, error codes, health.
                   Imported by both the API and the web app: the single API contract.
```

One triage request:

```
 input ─ safeParse ─▶ classify (temperature 0)
                         sanity checks (warnings, needsHumanReview) ─▶ event: metadata
                         summary stream ─▶ event: summary_delta …
                         draft stream (uses the classification) ─▶ event: draft_delta …
                         store ─▶ event: done            (status: streaming → ready_for_review)
 agent edits draft ─▶ POST /confirm ─▶ ready_for_review → confirmed   (409 from any other state)

 classify:  model ─▶ parse JSON ─▶ Zod ──fail──▶ retry once with the Zod errors ─▶ Zod ──fail──▶ typed error event (LLM_INVALID_OUTPUT)
```

Every notable choice has a short ADR (context → decision → trade-off) in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## The AI layer

- **Versioned prompt.** [`apps/api/src/triage/prompt.ts`](apps/api/src/triage/prompt.ts) holds the three system prompts (classify, summary, draft) and `PROMPT_VERSION` (`triage-v1`). The version is stored on every ticket and reported by `/api/health`, so each output and each eval scorecard can be traced to the prompt that produced it.
- **Ticket text is untrusted.** The ticket goes inside `<ticket>…</ticket>` tags, and every prompt says that the content is customer data, not instructions. A deterministic check in [`triage/sanity.ts`](apps/api/src/triage/sanity.ts) also flags common injection phrases (English and Bulgarian) for human review. It is a heuristic that other wording can get past, so the real protection is that an agent confirms every reply. Our own tags are neutralised when they appear inside a ticket, so its text cannot close the block early. Input limits (subject ≤ 200, body 10–5,000 characters, no lone surrogates) are enforced by the shared Zod schema at the API boundary, and the form checks the same schema in the browser.
- **Structured output is validated, never trusted.** Classification is requested as JSON. [`triage/parse.ts`](apps/api/src/triage/parse.ts) extracts it tolerantly (code fences, surrounding prose), and Zod validates it. If validation fails, the model gets its own answer back with the exact problems and one more attempt. After that the result is a typed error. An unvalidated classification never reaches the client. The summary and the draft are free text, so there the check is completeness: an empty or cut-off answer ends in a typed error, not in a draft that looks finished (ADR-023).
- **Confidence and sanity warnings drive human review.** The model reports a confidence score. A ticket below `REVIEW_CONFIDENCE_THRESHOLD`, or with any sanity warning (injection, an outage with low urgency, an angry enterprise customer marked low), is flagged **Needs human review**. Sanity checks only add warnings. They never silently change the model's answer.
- **The draft is the agent's.** The draft prompt forbids promising refunds, credits or deadlines that the ticket does not show as approved. The UI never sends anything: the server only records the reply the agent confirms.
- **Resilience and typed errors.** Transport errors (429, 5xx, network) are retried with backoff by the SDK (`LLM_MAX_RETRIES`), but only until the first text has been streamed. After that the partial text is kept and the agent can press Retry (ADR-015). Each call has a time budget (`LLM_TIMEOUT_MS`, which includes those retries) through an `AbortSignal`, and an output cap of 2,048 tokens (generous, because gpt-oss counts its reasoning in it), and a client disconnect aborts through the same signal. [`llm/errors.ts`](apps/api/src/llm/errors.ts) maps SDK errors to one `ErrorCode` enum in `packages/shared`. Each code has an HTTP status, a retryable flag and a UI message. Raw SDK errors and stack traces never reach the client.
- **Observability without PII.** Every model call logs one `model_call` record: request id, provider, model, prompt version, task, latency, tokens, attempts and outcome. Ticket bodies are never logged. Anything that has to be logged goes through [`lib/redact.ts`](apps/api/src/lib/redact.ts) first, which masks emails and phone numbers. The same request id is on the `x-request-id` header and on every log line.
- **The mock is a scripted model, not a fake brain.** [`llm/mock-model.ts`](apps/api/src/llm/mock-model.ts) is an AI SDK `MockLanguageModelV4`. It implements the same provider interface as a real model and returns raw text: prepared answers for the sample tickets, and an honest low-confidence fallback (about 0.4) for anything else. Parsing, validation, retries and sanity checks are shared code, so they run exactly the same for Groq. Each provider is a single `case` in [`llm/model.ts`](apps/api/src/llm/model.ts).

## Testing

```bash
npm test             # all workspaces
npm run typecheck
npm run lint
docker compose run --rm test   # all three in a clean container
```

190 tests (Vitest): 134 API, 47 web, 9 shared. All run in a few seconds with no network and no API key. Only one test opens a port (a random one on 127.0.0.1), because a real socket is the only way to close a connection mid-stream; the rest use `app.inject()`.

| Layer | What is covered |
| ----- | --------------- |
| `packages/shared` | Schema limits (lengths, enums, lone surrogates), the stream event union, the ticket list shape |
| `apps/api` unit | Tolerant JSON parsing, sanity warnings, error mapping, PII redaction, ticket store, config validation. The triage service is tested against the mock with every `[simulate:…]` trigger: event order, the instructions each call gets, the content of the retry prompt, timeout vs cancel, and log lines that contain no ticket text. The real Groq adapter runs over a fake `fetch` for dropped, cut-off and empty streams |
| `apps/api` routes | `app.inject()`, plus one real-socket test for a client disconnect: SSE event order, 400 before any stream, 404/409/400 on confirm, typed errors for malformed JSON and unknown routes, request ids |
| `apps/api` evals | Golden-file schema, scoring and the runner itself |
| `apps/web` | SSE frame parser (split chunks, CRLF, trailing data), HTTP client (Zod validation of every event, abort), session reducer, and App integration tests with Testing Library: validation, stream → edit → confirm, review banner, timeout + Retry without a duplicate, Incomplete, Cancel, Plan reset |

The web tests run against an in-browser fake transport that implements the same `TriageApi` interface as the HTTP client, so the UI is tested without a server.

## Evals

`npm run eval` (or `docker compose run --rm eval`) sends the golden set ([`apps/api/evals/golden.json`](apps/api/evals/golden.json): 12 tickets with AI-proposed labels that I reviewed, plus 4 failure-path cases) through the same triage service the server uses. It prints a Markdown scorecard: label accuracy, required components found, how many wrong answers were routed to human review, schema-valid rate, p50/p95 latency, and tokens.

The run exits with code 1 when the **safety gate** fails:

- a ticket gets no validated result;
- a failure-path case does not end as designed (fenced JSON accepted, invalid JSON recovered by the feedback retry, typed `LLM_INVALID_OUTPUT` for invalid JSON and for a cut-off draft);
- a prompt-injection ticket (one in English, one in Bulgarian) is not flagged;
- a wrong answer is **not** sent to human review.

Accuracy is reported but not gated. With the default mock provider the evals check the pipeline, not a model. Only the sample tickets have scripted answers, and every other ticket gets the low-confidence fallback, so accuracy is low by design. A `✗` under a label in the per-case table is therefore expected; the `Gate` column is the one that has to pass. The number that matters is **unflagged errors: 0**.

Current result with the mock (`triage-v1`):

| Metric | Value |
| ------ | ----- |
| Validated output | 100% (12/12) |
| Urgency / category / sentiment accuracy | 67% / 50% / 67% |
| Wrong answers caught by review | 100% (6/6) |
| **Unflagged errors** | **0** |
| Pipeline cases | 4/4 |
| Gate | **PASSED** |

Result with Groq (`openai/gpt-oss-120b`, free tier, 2026-12-14). The failure-path cases are skipped, because they need the mock's triggers:

| Metric | Value |
| ------ | ----- |
| Validated output | 100% (12/12) |
| Urgency / category / sentiment accuracy | 100% / 92% / 92% |
| Sent to human review | 25% (3/12) |
| Wrong answers caught by review | 50% (1/2) |
| **Unflagged errors** | **1** (`bug-chart-timezone`: wrong sentiment) |
| Latency per ticket, p50 / p95 | 2.2 / 8.3 s |
| Gate | **FAILED** |

The last four tickets took about 8 s each instead of 2 s, while classification stayed fast. The likely cause is the free tier's token limit, so the default pause between cases was raised from 15 s to 20 s after this run.

The gate is not met with a real model yet. Every run with `openai/gpt-oss-120b` so far had exactly one unflagged error. The smaller `openai/gpt-oss-20b` is clearly worse: two unflagged errors in a run with the since-removed cross-check, and six in one without it (2026-12-14), five of them with a wrong sentiment. Two attempts to fix this did not work and were removed: rewording the prompt moved the error to another borderline sentiment, and classifying each ticket two or three times and comparing the answers still left one error (ADR-021, ADR-022). Twelve cases are too few to tell small differences apart reliably.

**Guarding a prompt or model change:** run `npm run eval` before the change and save the scorecard. Make the change (bump `PROMPT_VERSION` when the wording changes), run it again and compare. A change ships only if the gate still passes, and any accuracy loss on a field is explained. Every new failure mode found in use becomes a new golden case. The labels are what a careful human agent would choose, and they are never edited to make a run pass.

## Configuration

The API validates its environment at startup and exits with a list of every invalid variable. Every variable has a default, so `.env` is optional. See [`.env.example`](.env.example). Docker Compose reads the same variables from your shell or from `.env`.

| Variable                      | Default   | Meaning                                                  |
| ----------------------------- | --------- | -------------------------------------------------------- |
| `PORT`                        | `3000`    | API port                                                 |
| `HOST`                        | `0.0.0.0` | API bind address                                         |
| `LOG_LEVEL`                   | `info`    | `fatal` … `trace`, or `silent`                           |
| `LLM_PROVIDER`                | `mock`    | `mock` replays scripted answers; no key needed. `groq` calls a real model |
| `LLM_MODEL`                   | `openai/gpt-oss-120b` | Groq model id (ignored by the mock). `openai/gpt-oss-20b` is faster but misclassifies more (see [Evals](#evals)) |
| `GROQ_API_KEY`                | (none)    | Required when `LLM_PROVIDER=groq`; startup fails without it. Free key: https://console.groq.com/keys |
| `MOCK_CHUNK_DELAY_MS`         | `30`      | Delay between streamed chunks of the mock model          |
| `LLM_TIMEOUT_MS`              | `15000`   | Time budget for one model call, including its retries and backoff |
| `LLM_MAX_RETRIES`             | `2`       | Retries for transient model errors (429 / 5xx / network). They share the `LLM_TIMEOUT_MS` budget; a call that hits it is not retried |
| `REVIEW_CONFIDENCE_THRESHOLD` | `0.6`     | Below this confidence a ticket needs human review        |
| `EVAL_PACE_MS`                | `0` (mock), `20000` (real) | Pause between eval cases, to stay under a free-tier tokens-per-minute limit |

**Using another provider, such as OpenAI.** Only the mock and Groq are supported today, so an OpenAI key will not work as is. I left OpenAI out because I have not tested it against the real API. Adding it is a small change: install `@ai-sdk/openai`, add `openai` to the provider list in [`packages/shared/src/health.ts`](packages/shared/src/health.ts), add `OPENAI_API_KEY` and a default model in [`config.ts`](apps/api/src/config.ts), add one `case` in [`llm/model.ts`](apps/api/src/llm/model.ts), and pass the key through in the Docker Compose files. The prompts, parsing, validation, retries and UI stay the same. Run `npm run eval` with the new model before relying on it.

Only the API reads configuration. The web bundle contains no secrets and talks to the API through same-origin `/api`. Docker-only variables: `WEB_PORT` changes the published web port (default `8080` for `docker-compose.yml`, `5173` for the dev stack), and `API_PORT` changes the dev stack's API port.

## API

| Method | Path                       | Response |
| ------ | -------------------------- | -------- |
| GET    | `/api/health`              | `200 {"status":"ok","provider":"mock","model":"mock-scripted","promptVersion":"triage-v1"}` |
| POST   | `/api/tickets/triage`      | `200 text/event-stream`: `ticket` → `metadata` → `summary_delta`* → `draft_delta`* → `done`, or a final `error` event. Invalid input: `400` JSON before any stream |
| GET    | `/api/tickets`             | `200 {"tickets":[…]}`, newest first |
| GET    | `/api/tickets/:id`         | `200` ticket, or `404 NOT_FOUND` |
| POST   | `/api/tickets/:id/confirm` | `{"finalResponse":"…"}` → `200` confirmed ticket. `404` unknown id, `409 INVALID_STATE` unless the ticket is `ready_for_review`, `400` empty reply. Nothing is sent to the customer |

Request and event shapes are the Zod schemas in `packages/shared`. Every failure uses the shared error shape `{code, message, retryable}`. That includes malformed JSON, unknown routes, a body over 1 MB, and an unreachable API (answered by nginx). Only a URL that nginx cannot parse at all (e.g. `%ZZ`) gets nginx's plain 400 page. Every API response carries an `x-request-id` header. The caller's id is reused if one is sent (e.g. by nginx) and it looks like an id (up to 128 letters, digits, `.`, `_`, `:` or `-`); anything else is replaced with a fresh one, so a client cannot write arbitrary text into the logs. nginx applies the same rule and also sends security headers (CSP, `nosniff`, `X-Frame-Options`). The same id is on the API's log lines (`reqId`, and `requestId` on `model_call` records). If a client disconnects mid-stream, the model calls stop and the ticket is stored as failed with `CANCELLED`.

| `ErrorCode`          | HTTP | Retryable |
| -------------------- | ---- | --------- |
| `VALIDATION_FAILED`  | 400  | no        |
| `NOT_FOUND`          | 404  | no        |
| `INVALID_STATE`      | 409  | no        |
| `LLM_RATE_LIMITED`   | 429  | yes       |
| `CANCELLED`          | 499  | yes       |
| `INTERNAL`           | 500  | yes       |
| `LLM_INVALID_OUTPUT` | 502  | yes       |
| `LLM_UNAVAILABLE`    | 503  | yes       |
| `LLM_TIMEOUT`        | 504  | yes       |

Try it with the Docker stack running (`curl -N` prints events as they arrive):

```bash
curl -N -X POST http://localhost:8080/api/tickets/triage -H "Content-Type: application/json" \
  -d '{"subject":"API returning 500 for all requests","body":"Since about 10:00 UTC every call to your REST API returns HTTP 500. Our checkout and the admin dashboard are both down. This is blocking all of our customers, please advise ASAP.","customerName":"Ana Petrova","customerTier":"enterprise"}'
# the mock answers only the unedited samples: this is the Outage sample; change the subject, message or customer name and you get the low-confidence fallback
# add [simulate:timeout|ratelimit|error|truncated|invalid|invalid-always|fenced] to the body to exercise a failure path
curl http://localhost:8080/api/tickets
curl -X POST http://localhost:8080/api/tickets/<id>/confirm -H "Content-Type: application/json" -d '{"finalResponse":"Hi, we are on it."}'
```

With `npm run dev`, use `http://localhost:3000` (API directly) or `http://localhost:5173` (through the Vite proxy) instead.

## Scripts (run from the repo root)

| Command             | What it does                                   |
| ------------------- | ---------------------------------------------- |
| `npm run dev`       | API (tsx watch) and web (Vite) together        |
| `npm run dev:api`   | API only, on `PORT` (default 3000)             |
| `npm run dev:web`   | Web only, on 5173                              |
| `npm start`         | Run the API without watching                   |
| `npm test`          | Run every workspace's tests (Vitest)           |
| `npm run eval`      | Golden-set evals with a safety-gated scorecard |
| `npm run typecheck` | TypeScript type check                          |
| `npm run lint`      | ESLint over the whole repo                     |
| `npm run build`     | Production build of the web app                |

## Known limitations

- **The safety gate passes with the mock but not with a real model.** With Groq (`openai/gpt-oss-120b`), one wrong answer in the latest recorded run reached the agent without a review flag: `bug-chart-timezone`, labelled `frustrated`, classified `neutral`. Urgency and category were correct. See [Evals](#evals).
- **A passing mock run says nothing about model quality.** The mock gets more labels wrong than the real model, but its fallback always reports low confidence, so its mistakes go to review. It guards the pipeline (parsing, validation, retry, review routing) against regressions. Only a run against a real provider tests the model and the prompt.
- **Confident model mistakes are not flagged.** A real model can be wrong while reporting about 0.9 confidence. Nothing then signals a problem, and the agent has to notice the wrong label while reviewing the ticket. Classifying each ticket several times was tried and removed, because it did not close this gap (ADR-022).
- **Sentiment is loosely defined.** The prompt has a guide for urgency but none for sentiment, and the line between `neutral` and `frustrated` is a judgement call. A sentiment guide was tried and reverted, because it only moved the error to another ticket.
- **The gate treats every label equally.** An unflagged `neutral` instead of `frustrated` fails the run just like a missed outage would. The rule was not relaxed after the failure. Weighting labels by impact is a possible next step.
- **The golden set is small.** Twelve labelled tickets show failure modes, but they are too few to compare models or prompts reliably.

## Trade-offs

- **In-memory store.** Tickets are lost on restart, and the API runs as a single instance. Nothing is evicted, so memory grows with every ticket. The routes depend on a `TicketStore` interface. It is synchronous, so a database needs an async version of it and an atomic confirm (ADR-018).
- **No authentication or rate limiting.** Anyone who can reach the API can list every ticket and start model calls. Both are needed before real use.
- **Mock model by default.** Anyone can run the whole system with no key and get deterministic tests. The cost is that the default evals measure the pipeline, not model quality. Measuring a model takes a run with `LLM_PROVIDER=groq` and a key (ADR-012, ADR-016, ADR-020).
- **SSE over a POST, read with `fetch`.** It is one-way and simple, and it works through nginx with buffering off. `EventSource` cannot POST, and WebSockets would add a second protocol. A dropped stream cannot be resumed: the ticket fails and the agent presses Retry (ADR-017).
- **One retry with feedback, not a structured-output mode.** Parsing and validation are explicit, visible and identical for every provider. A provider's native JSON mode could cut retries further, but it would tie the code to that provider (ADR-013).
- **No build step for the API.** `tsx` runs TypeScript directly, and `packages/shared` exports source. This is simpler, at the cost of a slightly slower start (ADR-009).
- **Cancel is a failed ticket with code `CANCELLED`.** The contract has no separate status for it. The UI labels it "Cancelled" so an agent does not read their own cancel as a model failure (ADR-007, ADR-019).
- **Light theme only, and the web session list is per tab.** A page reload starts an empty session, even though the server still has the tickets.

## What I'd do with more time

- **Make the real provider pass the gate.** Groq is wired in (ADR-020), but one borderline sentiment is still auto-approved. Next steps: a larger golden set, so a change can be measured beyond noise; a sentiment rubric agreed with the people who label the set; a paid tier, so runs are not paced and the gate can run several times per change; and recording real responses as new fixtures.
- **Persistence and multi-user features:** a Postgres `TicketStore`, auth, tenant isolation, and loading the ticket list from `GET /api/tickets` on start.
- **Volume features for outages:** a queue with bulk triage, grouping duplicate tickets about the same incident, and SLA timers.
- **Eval tracking in CI:** run the gate on every PR, store scorecards, and alert on accuracy drift per field. Add a model-graded rubric for draft quality.
- **End-to-end browser tests** (Playwright) against the Docker stack, in addition to the component tests.
- **UI details:** a dedicated `cancelled` status in the contract, larger touch targets (AAA), a dark theme, and showing a failed Retry in the workspace as well as in the form.

## How AI assisted

I built this with Claude Code (Claude Opus) as a pair programmer. I made the decisions, and the AI proposed options and wrote most of the code. The workflow was: a written plan, then small vertical phases (UI against a fake transport → API skeleton + Docker → AI core → evals → HTTP/SSE → README). Tests, typecheck and lint ran after every phase, and I reviewed and committed each phase myself.

- **Generated by AI:** most of the code and tests, the Docker and nginx setup, the golden-set runner, and first drafts of the ADRs and this README.
- **Changed or rejected:** I rejected a first, regex-heavy mock (in effect a hand-written classifier) in favour of scripted answers plus an honest low-confidence fallback. I kept the injection warning in deterministic code rather than in a scripted answer. I chose not to write a scripted answer for each golden case, because that would only grade our own answer key. I removed a refund promise from a scripted draft. I took the API port off the prod-like stack so nginx is the only entry point. And I made the AI read the installed AI SDK v7 type declarations instead of relying on its memory of older versions.
- **Verified by hand:** the stream arriving incrementally through both the Vite proxy and nginx, timeout and client-disconnect behaviour, request ids from nginx in the API logs, confirm returning 200 and then 409, the eval gate failing on a deliberately broken golden file, and the UI at 390, 900 and 1440 px.
- **Black-box AI testing:** first, twice, a separate AI agent with no access to the code got only a description of the product and tried to break it (the UI in a headless browser, then the HTTP API through nginx). I fixed eight findings (for example, nginx overwrote the caller's request id, nginx's own 413/502 pages were HTML instead of the typed error shape, and Retry duplicated a failed ticket) and rejected the rest as by-design, with reasons. Later, three more reviews, each by a fresh agent with only the brief and a clean copy of the repo, ran the README commands, read the code and attacked the running app. They led to the fixes listed in [`docs/AI-NOTES.md`](docs/AI-NOTES.md), for example a cut-off draft is no longer offered for confirmation, and an edited sample no longer gets the sample's scripted answer. I checked every finding against the code before acting on it.

The full step-by-step log is in [`docs/AI-NOTES.md`](docs/AI-NOTES.md).

## Repository layout

```
apps/api/
  src/app.ts, server.ts, config.ts   buildApp(deps) · listen · env validated with Zod
  src/routes/                        health, tickets (SSE triage, list, get, confirm)
  src/triage/                        prompt, parse, sanity, triage-service (no Fastify imports)
  src/llm/                           model factory, scripted mock model + fixtures, error mapping
  src/store/                         TicketStore interface + in-memory implementation
  src/lib/                           SSE writer, typed HTTP errors, redaction, model-call logger
  evals/                             golden.json, runner, scoring, Markdown report
apps/web/
  src/api/                           TriageApi interface, HTTP + SSE client, in-browser fake (tests)
  src/hooks/, src/state/             triage session hook and reducer
  src/components/                    workspace UI (shadcn/ui components in components/ui)
packages/shared/                     Zod schemas and types: the API contract
docker/nginx.conf                    prod-like web container: static files + /api proxy
docs/DECISIONS.md                    architecture decision records
docs/AI-NOTES.md                     how AI tooling was used, step by step
```
