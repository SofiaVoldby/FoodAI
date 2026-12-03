# Knowledge: frontend-engineer

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/aria-combobox-autocomplete.md](docs/aria-combobox-autocomplete.md) | WAI-ARIA APG combobox pattern for the ingredient autocomplete: roles, states, keys, focus |
| [docs/fetch-abort-and-live-regions.md](docs/fetch-abort-and-live-regions.md) | `fetch`, `AbortController`, `AbortSignal.timeout`, debouncing, ARIA live regions, `aria-busy` |
| [docs/safe-dom-and-modules.md](docs/safe-dom-and-modules.md) | `textContent` vs `innerHTML`, `<dialog>`, ES modules without a framework, images and `srcset` |
| [examples/combobox.js](examples/combobox.js) + [examples/01-combobox.e2e.mjs](examples/01-combobox.e2e.mjs) | An accessible autocomplete and a Playwright test of its keyboard and ARIA behaviour |
| [examples/02-latest-only-fetch.mjs](examples/02-latest-only-fetch.mjs) | Debounced search that aborts stale requests so old results never overwrite new ones |
| [examples/03-recipe-render.e2e.mjs](examples/03-recipe-render.e2e.mjs) | Rendering a recipe safely (text only, lists, `srcset`, attribution) and checking it in Chromium |

Run: `node examples/02-latest-only-fetch.mjs` (no deps); the `.e2e.mjs` files need `playwright`.
