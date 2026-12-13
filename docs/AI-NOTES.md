# AI tooling notes

Running log for the "How AI assisted" section of the README.

| Step | What AI generated | What I changed or rejected | What I verified by hand |
| ---- | ----------------- | -------------------------- | ----------------------- |
| Web scaffold | Workspace config, Vite/Tailwind/Vitest setup, placeholder layout, smoke test | | |
| Web workspace UI | Shared Zod schemas, fake transport, session reducer + hook, shadcn-based components, tests | Rejected a first, regex-heavy fake (in effect a hand-written classifier) in favour of recorded fixtures + a low-confidence fallback. Chose the 3-pane layout and the light-only theme. | |
