# FoodAI test layers and gates

Source: `docs/05-testing-and-accessibility.md` (project), built on the Playwright, Vitest (https://vitest.dev/guide/) and WCAG 2.2 (https://www.w3.org/TR/WCAG22/) docs. Auth parts rely on Supabase docs: https://supabase.com/docs/guides/auth/passwords, https://supabase.com/docs/guides/database/postgres/row-level-security, https://supabase.com/docs/guides/getting-started/api-keys (decisions D7-D11).

| Layer | Tool | What |
|---|---|---|
| Unit | Vitest | normalise/match, ingredient pairing, allow-list, bearer-header parsing, role check |
| Function integration | Vitest + `new Request()` + stub `Context`, mocked `fetch` with fixtures **and mocked Supabase** | every function's status codes, headers, error mapping, 401/403 matrix |
| DB (RLS) | Vitest/`pg` against a **local Postgres** with `supabase/migrations/**` | RLS, role-change trigger, signup trigger |
| E2E | Playwright (`--trace off`), `serviceWorkers: 'block'` except the offline spec | search, empty, failures, offline, **account flows**, console as admin/user with mocked GitHub |
| A11y | `@axe-core/playwright`, tags wcag2a/aa, 21a/aa, 22aa | every page state incl. auth screens; zero serious/critical |
| Manual | iPhone Safari + Chrome, Android Chrome (GMS) + Samsung Internet + Firefox; VoiceOver, TalkBack | install, offline, screen reader, **real Google account, real email, Deploy Preview OAuth refusal** |

## Fixtures (recorded with test key `1`)
`lookup.php?i=52772`, `filter.php?i=salmon` (8), `filter.php?i=zzzzqq` -> `{"meals":null}`, V1 multi-ingredient -> `{"meals":null}`, plus hand-made `{"meals":"Invalid API key"}` and a record with no thumb/instructions. Copies live in `knowledge/mealdb-api-expert/examples/fixtures/`.

## How Supabase is mocked (never a real project, never a secret key)
- The test environment sets `SUPABASE_URL=https://testref.supabase.co` and a fake `SUPABASE_PUBLISHABLE_KEY` (a made-up string, not a real key). `/api/config` returns them; the browser then talks only to the fake host.
- E2E: register routes **before** `page.goto`, on the context so every page and the service worker are covered:
  - `context.route('https://testref.supabase.co/auth/v1/**', handler)` for `signup`, `token?grant_type=password`, `token?grant_type=pkce`, `token?grant_type=refresh_token`, `recover`, `logout`, `user` (PUT = `updateUser`), `authorize` (fulfil with a 302 to `/auth/callback?code=abc`);
  - `context.route('https://testref.supabase.co/rest/v1/profiles*', handler)` returns `[{"role":"user"}]` or `[{"role":"super_admin"}]`, or `[]` for "no row". Flip it mid-test to prove the role is re-read.
  - Mocked JWTs are unsigned dummies built at runtime; the app never verifies them in the browser, the functions do (mocked `getUser`).
- Function tests: stub the Supabase client's `fetch` (or inject a fake `createClient`) so `auth.getUser(token)` and the `profiles` select are controlled; assert the outgoing `apikey` header is the publishable key and `Authorization` is the caller's token.
- DB tests: local Postgres only. Set `set local role authenticated` plus `request.jwt.claims`; the owner role runs the D10 bootstrap SQL.
- Build secret-looking strings (`sb_secret_`, `service_role`) at runtime in fixtures (`'sb_' + 'secret_'`), so the leak scan stays at zero matches without allow-list exceptions.
- CI fails if a Supabase secret-style variable exists in its environment.

## CI gates (all must pass before "done")
1. `vitest run` (unit + function integration, incl. 401/403 matrix R1-R21, K4-K6).
2. DB gate: RLS and trigger tests DB1-DB13 on a local Postgres. A skipped or missing suite fails.
3. Playwright E2E (search, failures, offline, account flows A1-A16, console A20-A24) + axe (zero serious/critical), Supabase mocked.
4. Leak scan: repo, `public/` and build output have no `sb_secret_`, no `service_role` JWT, no secret values (K1-K3, S2).
5. Env/config lint (only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; no `*.netlify.app` wildcard in committed Supabase config; deny list has the D7 additions).
6. Nightly (non-blocking): smoke test against real TheMealDB; approve flow against a sandbox repo; role gate end to end on `netlify dev`.
7. Manual per release: P1-P8, O8, VoiceOver, TalkBack, A2/A17/A18/A19.

## Auth and console security tests (must exist)
- Every protected function: no token 401; malformed, expired or forged token 401; `user` on `/api/meals/*` 200; `user` on `/api/agents|jobs|proposals` 403; `super_admin` 200.
- Role comes only from `profiles`, read with the caller's token on **every** request. `user_metadata`/`app_metadata`/header/query "role" is ignored. Demote in DB, next request is 403.
- RLS: own row only; no insert/update/delete as `authenticated`; role change blocked even if grants and a policy are added (trigger); signup trigger always writes `role = 'user'`.
- Sign-up and reset never reveal whether an email has an account (same neutral UI message). The doc caveat: `signUp` returns an obfuscated user only when both email and phone confirmation are enabled; otherwise `User already registered` comes back, so the UI must map both to the neutral message.
- Google: redirect to `/auth/v1/authorize` with `provider=google` and a `code_challenge` (PKCE); callback exchanges the code; errors are shown in `role="alert"`; Deploy Preview redirect is refused by the Supabase allow-list (manual).
- Approve re-checks the allow-list (try `.claude/agents/x.md`, `netlify.toml`, `supabase/**`, `public/auth/**`, `public/vendor/**`, `../x`, `public/sw.js`, and any root-level script: `public/evil-sw.js`, `public/x.MJS`, `public/x.cjs`; `public/js/new.js` stays allowed).
- Double Approve produces one commit; stale proposals are refused. Approve as `user` is 403 with zero GitHub calls.
- No secret value or bearer token appears in any response or log.
