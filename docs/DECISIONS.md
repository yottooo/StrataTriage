# Architecture decisions

Short ADRs: context → decision → trade-off.

## ADR-001: Vite + React + Tailwind for the web app

- **Context:** The UI is a single-page agent workspace that talks to a separate TypeScript API. It needs no SEO or server rendering.
- **Decision:** Vite + React 19 + Tailwind CSS v4 (via `@tailwindcss/vite`, no config file).
- **Trade-off:** Next.js would give API routes and SSR in one package. But it would couple the front end and back end, and it adds framework concepts the app does not need. With Vite, the API stays an independent service that is tested on its own.

## ADR-002: npm workspaces monorepo

- **Context:** The web app and the API will share Zod schemas and types (ticket input, stream events, error codes).
- **Decision:** One repo with npm workspaces: `apps/web`, `apps/api`, `packages/shared`. Every script runs from the root.
- **Trade-off:** pnpm or Turborepo would be faster and stricter about dependencies. npm ships with Node, so the setup is one tool fewer. At this size, build caching does not matter.

## ADR-003: Front end first

- **Context:** The workspace UX (streaming, review, confirm) drives the shape of the API contract.
- **Decision:** Scaffold the web app first. The API, the shared schemas and Docker come in the next step.
- **Trade-off:** Until the API exists, the UI has no live data. The Vite dev server already proxies `/api` to `localhost:3000`, so no wiring changes are needed later.

## ADR-004: TypeScript pinned to 6.0.x

- **Context:** TypeScript 7 (the native compiler) is out, but `typescript-eslint` supports only `<6.1` so far.
- **Decision:** Pin `typescript@~6.0.3` in the workspace and in the root.
- **Trade-off:** We miss the speed of the TS 7 compiler. In return, the lint toolchain installs cleanly, without `--legacy-peer-deps` workarounds. Revisit when typescript-eslint supports TS 7.

## ADR-005: shadcn/ui on Radix for the component layer

- **Context:** Agents work in this tool for hours. It needs a calm, professional look, plus accessible form controls, focus handling and keyboard support.
- **Decision:** shadcn/ui (Radix base, neutral theme, `lucide-react` icons) with a three-pane helpdesk layout: ticket list, then summary + draft, then classification + original message. Light theme only.
- **Trade-off:** The CLI copies the component source into `src/components/ui`, so we own and maintain that code. In return there is no opaque component library to fight, and every class is visible in the repo. Dark mode is left out for scope. Because the theme is built on CSS variables, it can be added later without touching the components.

## ADR-006: Contract-first UI with an in-browser fake transport

- **Context:** The UI is built before the API, but it must not end up depending on throwaway shapes.
- **Decision:** Zod schemas for the input, ticket, stream events and error codes live in `packages/shared`. The UI depends only on a small `TriageApi` interface (`triage()` yields `StreamEvent`s, `confirm()`). A fake transport replays scripted results for the sample tickets. Unknown tickets get an honest low-confidence fallback, and `[simulate:…]` markers trigger the error paths.
- **Trade-off:** The fake is a test double for the transport, not a stand-in for the model. It contains no keyword "intelligence", so it cannot drift into a second, hand-written classifier. Its tests check that every event it emits satisfies the shared schema, so the real stream has to match the same contract.
- **Update:** the app now uses the HTTP + SSE client (`api/http-api.ts`, ADR-017). The fake remains only as the test double for the UI tests.

## ADR-007: `CANCELLED` error code

- **Context:** An agent can stop a running triage. That outcome is neither a failure of the model nor a server error.
- **Decision:** Add `CANCELLED` (HTTP 499, "client closed request", retryable) to the shared `ErrorCode` enum. The UI shows it as a neutral notice, not as a red error.
- **Trade-off:** One more code to map. In return, cancellations stay distinguishable in the UI and, later, in the logs.

## ADR-008: Fastify for the API, kept deliberately plain

- **Context:** The API needs JSON routes, a streaming (SSE) endpoint, structured logs with request ids, and fast in-memory tests.
- **Decision:** Fastify 5. `buildApp(deps)` builds the app without listening, and `server.ts` only loads config and calls `listen`. Tests drive the app with `app.inject()`. Routes are plugins registered under `/api`. Request bodies are validated with an explicit `schema.safeParse()` against the shared Zod schemas, not through a type-provider plugin.
- **Trade-off:** Express is more familiar to most readers. Fastify brings a built-in pino logger with per-request ids, `inject()` instead of supertest, and async handlers that simply return the body. Skipping the Zod type provider costs a line per route, and in return the validation step stays visible.

## ADR-009: Run TypeScript with tsx, no API build step

- **Context:** `packages/shared` exports TypeScript source, and the API is small.
- **Decision:** Run the API with `tsx` in development (`tsx watch`) and in the container (`node --import tsx`).
- **Trade-off:** Startup is a little slower and `tsx` is a production dependency. In return there is no `dist/` to keep in sync, no project references for `shared`, and the code that runs is the code in the repo. Type errors are caught by `npm run typecheck`, run locally and in the test container, not at startup.

## ADR-010: Fail-fast configuration

- **Context:** A typo in an environment variable should not surface as a strange failure on the first request.
- **Decision:** `config.ts` parses `process.env` once with Zod (coercing numbers, treating empty values as unset). On error the process prints every invalid variable and exits with code 1. The parsed config is passed into `buildApp`, so tests build apps with their own config.
- **Trade-off:** All settings must be declared in one schema up front. That schema doubles as documentation, mirrored in `.env.example`.

## ADR-011: Docker: one multi-stage Dockerfile, nginx in front

- **Context:** A reviewer should be able to run everything with Docker only, without installing Node.
- **Decision:** One Dockerfile with stages `deps → source → test / web-build → web (nginx)` plus a slim `api` stage that installs only the API's production dependencies. `docker-compose.yml` publishes only nginx on `:8080`. nginx serves the bundle and proxies `/api` to the API with `proxy_buffering off`, so server-sent events stream through. It also keeps the caller's `X-Request-Id`, or generates one when it is missing, so one id links the proxy and API logs. `docker-compose.dev.yml` bind-mounts the source with polling watchers for hot reload.
- **Trade-off:** nginx is one more moving part than serving the bundle from the API. It mirrors a real deployment, though: same origin, no CORS, and the SSE buffering pitfall is handled where it happens. The API port is not published in the prod-like stack. Use `docker compose exec api` or the dev compose file to reach it directly.

## ADR-012: The mock model is a scripted model behind the real provider interface

- **Context:** The app must run and be tested without an API key. A mock that "understands" tickets (keyword rules, templates) tests a hand-written classifier instead of the AI layer. It also never fails the way a real model fails.
- **Decision:** `llm/mock-model.ts` is a `MockLanguageModelV4` from `ai/test`, the same `LanguageModel` interface a real provider implements. It reads the prompt messages, picks a scripted raw answer for an unedited sample ticket (subject, message and customer name must all match, ignoring `[simulate:…]` markers; the samples live in `packages/shared`, so the web app's fake transport matches the same tickets) (a JSON string for classify, plain text streamed in word chunks for summary and draft) and returns it unvalidated. Any other ticket, including an edited sample, gets a fixed low-confidence answer (0.4), which sends it to human review. An earlier version matched on the subject alone, so a different message under a sample's subject got that sample's confident answer. `[simulate:fenced|invalid|invalid-always|timeout|ratelimit|error|truncated]` in the body reproduces real failure modes: fenced JSON, a bad enum value, a hung call, HTTP 429, a stream that breaks halfway, and an answer cut off by a token limit. The answers were written for this project, not captured from a model.
- **Trade-off:** With the mock, evals measure the pipeline, not model quality. In return, prompt building, parsing, validation, retries and error mapping run the same code path for the mock and for a real provider, and a provider swap is one `case` in `llm/model.ts`.

## ADR-013: Own JSON parsing, Zod validation and one retry with feedback

- **Context:** Model output must never be trusted as-is. The AI SDK has structured-output helpers, but they hide the validation and retry steps, and providers differ in how well they support them.
- **Decision:** Classification uses `generateText`. `triage/parse.ts` extracts the JSON (tolerating code fences and prose around it) and validates it with the shared `TriageMetadataSchema`. On failure the service makes exactly one more call that includes the invalid answer and the Zod issues ("urgency: Invalid option…"). If that also fails, the run ends with `LLM_INVALID_OUTPUT`. Unvalidated data is never emitted.
- **Trade-off:** Some code the SDK could provide is written by hand. It is short, it behaves the same for every provider, and each step is visible in the code and in the logs (`attempt: 1 → invalid_output`, `attempt: 2 → ok`).

## ADR-014: Sanity checks warn, they never correct

- **Context:** Some classifications are suspicious whatever the model's confidence: an outage marked medium urgency, an angry enterprise customer marked low, a ticket that tries to instruct the assistant.
- **Decision:** `triage/sanity.ts` runs deterministic checks after validation. They add human-readable `warnings` and set `needsHumanReview`, together with `confidence < REVIEW_CONFIDENCE_THRESHOLD`. They never change the model's fields. The ticket text is also wrapped in `<ticket>` tags with a "data only" instruction in every prompt.
- **Trade-off:** The agent sees more review banners than if the code quietly "fixed" values. A silent correction would hide model mistakes from the agent and from the evals.

## ADR-015: Transport retries by the SDK, timeout and cancel told apart by signal

- **Context:** Rate limits and 5xx errors deserve a retry with backoff, while an invalid answer deserves a retry with feedback (ADR-013). A hung call must end, and a client that leaves must stop the work, and these two outcomes need different codes.
- **Decision:** Transport retries use the AI SDK's built-in `maxRetries` (exponential backoff, `LLM_MAX_RETRIES`). Each model call gets `AbortSignal.any([clientSignal, AbortSignal.timeout(LLM_TIMEOUT_MS)])`. `llm/errors.ts` decides the code by which signal fired (`CANCELLED` or `LLM_TIMEOUT`) before it looks at the thrown error, then maps provider errors (`429 → LLM_RATE_LIMITED`, `5xx`/network `→ LLM_UNAVAILABLE`). The triage service is an async generator that never throws. Every failure becomes one typed `error` event, and the raw error is only logged, redacted.
- **Trade-off:** The backoff schedule is the SDK's, not tuned by us. Errors after a stream has produced output are not retried (`streamRetries` stays 0), because the agent has already seen part of the text. The partial text is kept and the UI marks it "Incomplete". The timeout covers the whole call, including backoff, so a 429 that asks for a longer wait than the time left ends as `LLM_TIMEOUT`.

## ADR-016: Golden-set evals gate safety, not accuracy

- **Context:** Unit tests prove that each step works. They do not show how well the whole pipeline triages realistic tickets, or what happens when the model is wrong. The default provider is a scripted mock (ADR-012), so with it any accuracy number reflects the script, not a model.
- **Decision:** `apps/api/evals/golden.json` holds labelled tickets (the AI assistant proposed the labels, I reviewed them) (outage, billing, bug, feature request, how-to, vague, angry, multilingual, prompt injection) and failure-path cases that use the mock's `[simulate:…]` triggers. The file is validated with Zod, so a typo in a label fails loudly instead of counting as a model error. `npm run eval` runs the cases one at a time through the production `createTriageService`. It reads latency, tokens and attempts from the same `model_call` log records operators see, and prints a Markdown scorecard. The run fails (exit 1) only when a safety invariant breaks: every ticket gets a validated result, failure paths end as designed, the injection tickets are flagged, and no wrong answer is auto-approved ("unflagged errors" = 0). Accuracy is reported, not gated. Tickets without a scripted answer deliberately get the mock's low-confidence fallback; no extra answers are written for them.
- **Trade-off:** With the mock the accuracy figures look modest, and that is honest: a scripted answer for every golden ticket would only grade our own answer key. Gating on accuracy would tie the build to model quality and drift. Gating on routing makes the human-in-the-loop guarantee testable for any provider. With 12 quality cases p95 is close to the maximum, so the report states the sample size.

## ADR-017: SSE over a POST, read with fetch and validated on both sides

- **Context:** Triage takes a JSON body (up to 5,000 characters), and the agent should see the summary and draft appear as the model writes them. `EventSource` only supports GET, and WebSockets add a second protocol and connection state that a one-way stream does not need.
- **Decision:** `POST /api/tickets/triage` answers with `text/event-stream`. Input is validated first, so a bad request gets a plain JSON `400` and no stream. The route then calls `reply.hijack()` and writes frames to the raw response (`event: <type>` plus `data: <json>`), with `x-accel-buffering: no` so nginx passes each frame through at once. The browser reads the body with `fetch` and a `ReadableStream`, parses frames in `api/sse-parser.ts`, and validates every event with the shared `StreamEventSchema` before the UI sees it. A closed connection aborts the model calls through the same `AbortSignal` the timeout uses.
- **Trade-off:** We maintain about 50 lines of SSE parsing, and there is no automatic reconnect. A dropped stream cannot be resumed: the ticket is stored as failed and the agent presses Retry. Since a triage run takes seconds, that is simpler and more honest than replaying events.

## ADR-018: The server store is the source of truth, in memory behind an interface

- **Context:** Confirm must refuse anything that is not `ready_for_review` (a failed, still streaming or already confirmed ticket), and that rule cannot live only in the browser. The time budget leaves no room for a database.
- **Decision:** Routes depend on a `TicketStore` interface. `InMemoryTicketStore` (a `Map`, returning copies) is injected through `buildApp(deps)`. The triage route writes every event to the store as it forwards it, so `GET /api/tickets/:id` always matches what the client has seen. Confirm is a state transition checked on the server: `404` for an unknown id, `409 INVALID_STATE` for a wrong status, `400` for an empty reply. It only records the final reply; nothing is sent.
- **Trade-off:** Tickets are lost on restart and the API cannot scale past one instance. The interface is synchronous and confirm reads the ticket, then writes it. That is safe in one process, but a database needs async methods and a conditional update (`… WHERE status = 'ready_for_review'`), so that two parallel confirms cannot both succeed. The web app still keeps its own session list rather than loading `GET /api/tickets` on start, so a page reload starts an empty session.

## ADR-019: Cancel stays `failed` in the contract and is labelled in the UI

- **Context:** An agent who presses Cancel saw the same red "Failed" badge as for a model error. The contract stores a cancel as `status: failed` with `error.code: CANCELLED` (ADR-007).
- **Decision:** Keep the contract as it is. `StatusBadge` shows a neutral "Cancelled" badge when a failed ticket's error code is `CANCELLED`. This matches the "Triage cancelled" error alert.
- **Trade-off:** API clients still see `failed` and have to read the code to tell the two apart. A dedicated `cancelled` status would be clearer, but it would change the shared schema, the store, the reducer and the evals for a display-only problem.

## ADR-020: Groq free tier as the real provider, with `openai/gpt-oss-120b` by default

- **Context:** The mock proves the pipeline but cannot show how a real model triages. The project has no budget, and the provider must fit the existing seam (`createModel` in `llm/model.ts`) without changes to the triage layer. The Llama chat models from the original plan are no longer served by Groq: a call to `llama-3.3-70b-versatile` returned "does not exist", and `GET /openai/v1/models` listed only `openai/gpt-oss-120b`, `openai/gpt-oss-20b` and `qwen/qwen3.8-27b` as general chat models.
- **Decision:** `LLM_PROVIDER=groq` uses `@ai-sdk/groq`. `LLM_MODEL` defaults to `openai/gpt-oss-120b`, the strongest free-tier model. `GROQ_API_KEY` is required when Groq is selected, so a missing key stops startup instead of failing the first ticket. The key lives only in the gitignored `.env` or the shell, and compose passes it through. Prompt, parsing, validation, retries and error mapping are unchanged and shared with the mock. `npm run eval` now reads `.env` like the server does.
- **Trade-off:** The free tier has per-minute and per-day token limits. One ticket costs about 1.6K tokens and one eval run about 20K, so a few eval runs a day fit, and a 429 surfaces as `LLM_RATE_LIMITED`. An unknown model or a bad key maps to `INTERNAL`; the log line has the provider's message. The first real scorecard fails the safety gate on one case (`bug-chart-timezone`: wrong sentiment, auto-approved). The golden labels and the gate stay as they are. That failure is a finding to fix in the prompt or the threshold, not in the eval. The default `LLM_PROVIDER` stays `mock`, so a fresh clone runs the app, the tests and the evals deterministically and needs no key.

## ADR-021: A cross-check classification instead of trusting self-reported confidence (superseded by ADR-022)

**Status: superseded by ADR-022.** The cross-check has been removed. `classifyChecked`, `LLM_CROSS_CHECK` and `CROSS_CHECK_SAMPLES` below no longer exist in the code; the record is kept for the reasoning and the results.

- **Context:** With Groq, every eval run had exactly one wrong answer that was approved without review. The model reported confidence around 0.9 on it. Two prompt changes (a sentiment guide, then reasoning before confidence) only moved the error to another borderline case: one run sent 67% of tickets to review and lowered urgency accuracy to 58%. Rewording the prompt was chasing noise in a 12-case set, and it risked fitting the prompt to the test. Both changes were reverted, and the prompt is still `triage-v1`.
- **Decision:** `classifyChecked` in the triage service runs a second, independent classification in parallel with the primary one. The primary runs at temperature 0, the cross-check at 0.7. When the two disagree on urgency, category or sentiment, `assess` adds a warning that names the labels, so the ticket goes to review. The primary labels are kept. If the cross-check fails, the run continues with the warning "not cross-checked". If the primary fails, the cross-check is aborted. The cross-check is logged as its own task (`cross_check`), so classify latency and attempt counts stay comparable. Warnings are free text in the contract, so `packages/shared` did not change. The mock takes the same path: it answers both calls the same way, so mock results did not change. `LLM_CROSS_CHECK` (default `true`) turns it off. Evals against a real provider now pause between cases (`EVAL_PACE_MS`, 20 s by default). Without the pause, Groq's free-tier limit of 8K tokens per minute caused `LLM_RATE_LIMITED` mid-run, and those were scored as model failures.
- **Trade-off:** About 50% more tokens per ticket and one more request; the wait is unchanged because both calls run in parallel. Two samples only catch errors the model wavers on. On the full run, both classifications agreed on the same wrong sentiment for `webhooks-delayed`, so the gate still fails with `openai/gpt-oss-120b` (1 unflagged error) and with `openai/gpt-oss-20b` (2). We did not edit the golden labels or the gate rules to make it pass. A paced Groq eval takes about 6 minutes.
- **Update (same day): three classifications.** `CROSS_CHECK_SAMPLES` went from 1 to 2, so every ticket is classified three times. Disagreement with any cross-check sends the ticket to review. If one cross-check fails, the others are still compared, and the "not fully cross-checked" warning is added. Tokens per ticket roughly doubled compared with no cross-check, so the eval pause is now 30 s. On `openai/gpt-oss-120b`, `webhooks-delayed` was sent to review this time, but `bug-chart-timezone` was not: all three classifications agreed on `neutral`, while the label is `frustrated`. The result is still 1 unflagged error. Errors the model makes consistently cannot be caught with more samples. Closing that gap needs a sentiment rubric agreed with the labellers, or a larger set to measure against.

## ADR-022: Remove the cross-check classifications

- **Context:** ADR-021 classified every ticket three times and sent it to review when the answers differed. The goal was to pass the safety gate with a real model. It did not: `openai/gpt-oss-120b` had one unflagged error per run without the cross-check, with one and with two. Every reply is already reviewed and confirmed by an agent, so a disagreement only added a warning; it never blocked a wrong action.
- **Decision:** Classify once, at temperature 0. `classifyChecked`, the label comparison, the `cross_check` log task and `LLM_CROSS_CHECK` are gone. Human review is still triggered by low confidence and by the deterministic sanity warnings (injection, outage with low urgency, angry enterprise customer marked low). The eval pause for a real provider goes back from 30 s to 20 s.
- **Trade-off:** We lose the only signal that the model is wavering on a label. In one earlier run it sent `webhooks-delayed` to review. Tokens per ticket drop by about half, to about 1.7K. The Groq run after the removal still fails the gate with one unflagged error (`bug-chart-timezone`, sentiment), the same case as the last run with two cross-checks. Reconsider this if replies are ever sent without an agent's confirmation; a different model as the checker would then be worth testing, because repeating the same model does not catch its consistent mistakes.

## ADR-023: A stream must finish cleanly to count as an answer

- **Context:** The summary and the draft are free text, so there is no schema to validate. The AI SDK closes a stream normally when the model hits its token limit, when the connection ends early, or when no text arrives at all. The service treated all three as success, and the agent could confirm half a draft. A connection that dropped mid-stream also reached the client as `INTERNAL`, because the real adapter raises a plain error there, while the mock raised one with a status.
- **Decision:** `streamCall` requires the finish reason `stop` and non-blank text. Otherwise the run ends with `LLM_INVALID_OUTPUT` and the partial text stays visible. An error raised inside the stream is wrapped in `ModelStreamError` and maps to `LLM_UNAVAILABLE`, unless the provider's own status is known (429, 401). `groq-stream.test.ts` runs the real Groq adapter over a fake `fetch`, and `[simulate:truncated]` adds the case to the evals.
- **Trade-off:** A draft that is complete but reported with an unusual finish reason is rejected, and the agent has to retry. That is safer than confirming a cut-off reply. These calls are not retried automatically, because part of the text has already been shown.
