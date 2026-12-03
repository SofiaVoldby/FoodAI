# FoodAI test layers and gates

Source: `docs/05-testing-and-accessibility.md` (project), built on the Playwright, Vitest (https://vitest.dev/guide/) and WCAG 2.2 (https://www.w3.org/TR/WCAG22/) docs.

| Layer | Tool | What |
|---|---|---|
| Unit | Vitest | normalise/match, ingredient pairing, allow-list, session signing |
| Function integration | Vitest + `new Request()` + stub `Context`, mocked `fetch` with fixtures | every function's status codes, headers, error mapping |
| E2E | Playwright (`--trace off`), `serviceWorkers: 'block'` except the offline spec | search, empty, failures, offline, console auth/approve with mocked GitHub |
| A11y | `@axe-core/playwright`, tags wcag2a/aa, 21a/aa, 22aa | every page state; zero serious/critical |
| Manual | iPhone Safari + Chrome, Android Chrome (GMS) + Samsung Internet + Firefox; VoiceOver, TalkBack | install, offline, screen reader |

## Fixtures (recorded with test key `1`)
`lookup.php?i=52772`, `filter.php?i=salmon` (8), `filter.php?i=zzzzqq` → `{"meals":null}`, V1 multi-ingredient → `{"meals":null}`, plus hand-made `{"meals":"Invalid API key"}` and a record with no thumb/instructions. Copies live in `knowledge/mealdb-api-expert/examples/fixtures/`.

## CI gates (all must pass before "done")
1. `vitest run`.
2. Playwright E2E + axe (zero serious/critical).
3. Secret scan of `public/` output.
4. Nightly (non-blocking): smoke test against real TheMealDB; approve flow against a sandbox repo.

## Console security tests (must exist)
- Every console endpoint returns 401 without a valid session, 403 on a cross-site POST.
- Approve re-checks the allow-list (try `.claude/agents/x.md`, `netlify.toml`, `../x`, `public/sw.js`).
- Double Approve produces one commit; stale proposals are refused.
- No secret value appears in any response or log.
