# Knowledge: qa-engineer

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/playwright-mocking-offline-service-workers.md](docs/playwright-mocking-offline-service-workers.md) | `page.route` / `route.fulfill`, modifying responses, HAR replay, `setOffline`, service workers in tests |
| [docs/playwright-accessibility-and-emulation.md](docs/playwright-accessibility-and-emulation.md) | `@axe-core/playwright` usage, what automation can't catch, device emulation and its limits, locators |
| [docs/foodai-test-gates.md](docs/foodai-test-gates.md) | FoodAI's test layers, fixtures, CI gates and manual device checks |
| [examples/01-normalise.test.mjs](examples/01-normalise.test.mjs) | Vitest unit tests (table-driven) for ingredient matching |
| [examples/02-search.e2e.mjs](examples/02-search.e2e.mjs) | Playwright: mocked `/api/meals/*`, results, empty and error states, live-region announcements, keyboard flow |
| [examples/03-axe.e2e.mjs](examples/03-axe.e2e.mjs) | axe scan of several page states with WCAG tags; shows a real violation being caught |

Run (from a folder with `vitest`, `playwright` and `@axe-core/playwright` installed): `npx vitest run examples/01-normalise.test.mjs`, `node examples/02-search.e2e.mjs`, `node examples/03-axe.e2e.mjs`. The E2E examples use the Playwright library API so they run without a config file; in the repo the same steps go in `@playwright/test` specs.
