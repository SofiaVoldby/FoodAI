# Knowledge: mealdb-api-expert

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/endpoints-and-search.md](docs/endpoints-and-search.md) | Base URLs, every free and premium endpoint: search by name/letter, lookup by ID, random, filter by ingredient/category/area, lists |
| [docs/recipe-record-ingredients-instructions-images.md](docs/recipe-record-ingredients-instructions-images.md) | The full meal record, ingredient/measure pairing, instructions, meal and ingredient images |
| [docs/keys-limits-terms.md](docs/keys-limits-terms.md) | API key rules, premium features, unknown rate limit, 100-item cap, attribution, terms |
| [docs/errors-empty-results-and-caching.md](docs/errors-empty-results-and-caching.md) | `{"meals":null}`, legacy shapes, missing fields, proxy error mapping, caching plan |
| [examples/01-parse-meal-record.mjs](examples/01-parse-meal-record.mjs) | Turn a lookup response into ingredients + steps (runs on a recorded fixture) |
| [examples/02-proxy-url-builder.mjs](examples/02-proxy-url-builder.mjs) | Allow-listed proxy that builds TheMealDB URLs and normalises errors (runs with a stubbed fetch) |
| [examples/03-have-missing-ranking.mjs](examples/03-have-missing-ranking.mjs) | Normalise ingredients and rank recipes by fewest missing (runs on fixtures) |
| `examples/fixtures/` | Real responses recorded on 2026-12-03 with test key `1` |

Run all examples: `node examples/01-parse-meal-record.mjs && node examples/02-proxy-url-builder.mjs && node examples/03-have-missing-ranking.mjs` (Node 20+, no dependencies). Each prints `OK` lines and exits non-zero on failure.
