# AI tooling notes

Running log for the "How AI assisted" section of the README.

| Step | What AI generated | What I changed or rejected | What I verified by hand |
| ---- | ----------------- | -------------------------- | ----------------------- |
| Web scaffold | Workspace config, Vite/Tailwind/Vitest setup, placeholder layout, smoke test | | |
| Web workspace UI | Shared Zod schemas, fake transport, session reducer + hook, shadcn-based components, tests | Rejected a first, regex-heavy fake (in effect a hand-written classifier) in favour of recorded fixtures + a low-confidence fallback. Chose the 3-pane layout and the light-only theme. | |
| Black-box UI test | An AI tester with no access to the code drove the UI in headless Chrome. The findings were then checked against the code | Accepted 4 fixes: on narrow screens a failure now shows before the classification; Retry replaces the failed ticket instead of duplicating it; long unbroken text wraps instead of being clipped; partial output after a failure is marked "Incomplete". Rejected 2 findings as by-design for a fake transport. | Reviewed screenshots at 390 / 900 / 1440 px by eye |
