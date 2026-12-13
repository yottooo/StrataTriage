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
- **Decision:** Zod schemas for the input, ticket, stream events and error codes live in `packages/shared`. The UI depends only on a small `TriageApi` interface (`triage()` yields `StreamEvent`s, `confirm()`). Until the HTTP + SSE client exists, a fake transport replays recorded results for the sample tickets. Unknown tickets get an honest low-confidence fallback, and `[simulate:…]` markers trigger the error paths.
- **Trade-off:** The fake is a test double for the transport, not a stand-in for the model. It contains no keyword "intelligence", so it cannot drift into a second, hand-written classifier. Its tests check that every event it emits satisfies the shared schema, so the real stream has to match the same contract.

## ADR-007: `CANCELLED` error code

- **Context:** An agent can stop a running triage. That outcome is neither a failure of the model nor a server error.
- **Decision:** Add `CANCELLED` (HTTP 499, "client closed request", retryable) to the shared `ErrorCode` enum. The UI shows it as a neutral notice, not as a red error.
- **Trade-off:** One more code to map. In return, cancellations stay distinguishable in the UI and, later, in the logs.
