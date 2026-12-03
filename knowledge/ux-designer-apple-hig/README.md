# Knowledge: ux-designer-apple-hig (Wren)

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/hig-searching.md](docs/hig-searching.md) | HIG search best practices and how they shape FoodAI's home and results |
| [docs/hig-alerts-and-confirmation.md](docs/hig-alerts-and-confirmation.md) | When to use an alert, copy rules, button titles/placement, destructive style, Cancel — applied to Approve and errors |
| [docs/hig-buttons-touch-loading-accessibility.md](docs/hig-buttons-touch-loading-accessibility.md) | Hit regions (44×44 pt), button labels, loading guidance, accessibility essentials |
| [examples/01-ingredient-search-flow.md](examples/01-ingredient-search-flow.md) | End-to-end flow spec for "what can I cook with X?" |
| [examples/02-state-copy.json](examples/02-state-copy.json) + [examples/02-check-copy.mjs](examples/02-check-copy.mjs) | Every empty/loading/error/offline state with its copy and action, plus a linter for the HIG copy rules |
| [examples/03-approve-flow.md](examples/03-approve-flow.md) | Console review → Approve confirmation flow |

Run: `node examples/02-check-copy.mjs` (no deps).
