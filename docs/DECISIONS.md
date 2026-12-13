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
