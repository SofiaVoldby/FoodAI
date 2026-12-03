---
name: testing-automation
description: "FoodAI test strategy and tooling: Vitest unit/function tests with TheMealDB fixtures, Playwright E2E with mocks and offline, axe, device matrix, Agent Console security tests and CI gates. Use when writing tests or checking a change is done."
---
# Testing & test automation

Full plan: docs/05.

- **Vitest:** pure logic (normalise, match, ingredient pairing, allow-list, session signing) and function handlers called with `new Request()` + a stub `Context`. `fetch` is mocked with recorded fixtures:
  - `lookup 52772`,
  - `filter salmon`,
  - `{"meals":null}`,
  - a legacy string response,
  - a record with a missing thumb and missing instructions.
- **Playwright** (`--trace off`): against `netlify dev` or a Deploy Preview, `page.route('/api/**')` mocks, `context.setOffline(true)`, plus `@axe-core/playwright` with zero serious/critical violations.
- **Must-cover:**
  - ingredient and name search, empty results, upstream timeout/5xx/429/non-JSON;
  - manifest members, service worker registration, offline cases O1–O8;
  - console auth A1–A12, approval AP1–AP8 (**sandbox repo only**), path table, secrets S1–S7.
- **Manual per release:** install P1–P8 on a real iPhone and Android device; VoiceOver and TalkBack passes.
- **CI gates:** unit → E2E + axe → secret scan of `public/` → (nightly) live TheMealDB smoke test with key `1`.
- Every bug fix adds a failing test first. Never skip or disable a test to get green.
