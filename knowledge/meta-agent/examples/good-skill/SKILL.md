---
name: recipe-fixtures
description: "How to capture, store and use TheMealDB fixtures in FoodAI tests. Use when adding a test that needs recipe data or when a fixture looks outdated."
---
# Recipe fixtures

Source: https://www.themealdb.com/api.php

## Rules
- Store raw API responses unchanged in `tests/fixtures/<endpoint>-<arg>.json` (e.g. `lookup-52772.json`).
- Keep one empty-result fixture: `{"meals":null}` — that is how TheMealDB says "no results".
- Capture with the test key `1` only; never put a paid key in a URL you save.
- Ingredients live in `strIngredient1..20` / `strMeasure1..20`; empty slots can be `""` or `null` — keep both kinds in fixtures.

## Steps
1. Fetch once, save, commit with the test.
2. Mock `/api/meals/*` in Playwright with `route.fulfill({ json })`.
3. If TheMealDB changes shape, update the fixture and the parser together. ⚠️ TheMealDB has no published changelog.
