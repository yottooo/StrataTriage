# StrataTriage

An AI-assisted workspace for support agents. When incoming tickets pile up (for example during an outage), reading, classifying and replying to each one by hand becomes the bottleneck. StrataTriage takes a raw ticket, streams back a short summary with structured metadata (urgency, category, sentiment, affected components), and prepares a draft reply. The agent reviews and edits the draft and explicitly confirms it. Nothing is ever sent automatically.

> Status: work in progress. The web workspace runs end to end against an in-browser fake transport (see ADR-006 in `docs/DECISIONS.md`). The API, AI pipeline and evals are coming next.

## Prerequisites

- Node.js 22+ (developed on Node 24, see `.nvmrc`)
- npm 10+

## Getting started

```bash
npm install
npm run dev        # web app on http://localhost:5173
```

## Scripts (run from the repo root)

| Command             | What it does                        |
| ------------------- | ----------------------------------- |
| `npm run dev`       | Start the Vite dev server           |
| `npm test`          | Run the test suite (Vitest)         |
| `npm run typecheck` | TypeScript type check               |
| `npm run lint`      | ESLint over the whole repo          |
| `npm run build`     | Production build of the web app     |

## Repository layout

```
apps/web/          React + Vite + Tailwind + shadcn/ui front end
packages/shared/   Zod schemas and types shared by web and API (ticket, stream events, error codes)
docs/DECISIONS.md  Architecture decision records
docs/AI-NOTES.md   Notes on how AI tooling was used
```
