---
name: testing-automation
description: "FoodAI test strategy and tooling: Vitest unit/function tests with TheMealDB fixtures and mocked Supabase, local-Postgres RLS tests, Playwright E2E with mocks and offline, axe, device matrix, auth/role/key-leak tests and the 8 CI gates. Use when writing tests or checking a change is done."
---
# Testing & test automation

Full plan and exact case wording: docs/05 (§5.6 accounts, roles and console; §5.8 CI gates).

- **Vitest:** pure logic (normalise, match, ingredient pairing, allow-list, bearer-header parsing, role checks) and function handlers called with `new Request()` + a stub `Context`. `fetch` is mocked with recorded fixtures:
  - `lookup 52772`,
  - `filter salmon`,
  - `{"meals":null}`,
  - a legacy string response,
  - a record with a missing thumb and missing instructions.
- **Playwright** (`--trace off`): against `netlify dev` or a Deploy Preview, `page.route('/api/**')` mocks, `context.setOffline(true)`, plus `@axe-core/playwright` with zero serious/critical violations.
- **Supabase is always mocked in CI** (D7): Playwright routes `https://<ref>.supabase.co/auth/v1/**` and `/rest/v1/profiles*` (fake project URL served by `/api/config` from test env); Vitest mocks the Supabase client. CI never uses a real Supabase project, a Google account or a secret key.
- **Test layers (docs/05 §5.6):** U unit, F function integration, E2E, DB (local Postgres), M manual.
- **Must-cover:**
  - ingredient and name search, empty results, upstream timeout/5xx/429/non-JSON;
  - manifest members, service worker registration, offline cases O1–O11 (O9–O11: offline auth screens, stored session kept offline, `/api/config` cache);
  - **A1–A24** account flows and Agents page (sign up, sign in, wrong password gives the same message, logout, forgot/reset, Google PKCE, callback errors, refresh, `user` sees no Agents, role flip). A2 and A17–A19 are manual;
  - **R1–R21** function authorization matrix: no/malformed/garbage/expired/forged token → 401, `user` on admin routes → 403, `super_admin` → 200, no profile row → 403, role claims in metadata ignored, **role re-read every request**, profiles query uses the user's token, console 404 outside production, Origin check, `/api/config` shape;
  - **DB1–DB13** RLS and trigger tests on local Postgres with `supabase/migrations/**` applied (own row only, no insert/update/delete, guard trigger still blocks a `role` change, owner can, signup trigger forces `role = 'user'`, schema checks). A skipped DB suite fails the gate;
  - **K1–K6** no secret key anywhere (`sb_secret_`, `service_role` JWT, env names, error-path logs without tokens);
  - **AX1–AX12** auth screen accessibility;
  - approval AP1–AP8 (**sandbox repo only**) and **AP9** (Approve, Reject, Revise as `user` → 403, zero GitHub calls); path table (include case variants such as `public/Console/x.js`: deny globs are case-insensitive); secrets S1–S7.
- **Manual per release:** install P1–P8 on a real iPhone and Android device; VoiceOver and TalkBack passes; A2, A17, A18, A19 (real inbox, real Google account, Deploy Preview OAuth refusal); Dashboard checklist (email confirmation on, asymmetric signing keys on, exact Redirect URLs, no `*.netlify.app` wildcard).
- **CI gates (8, docs/05 §5.8):**
  1. `vitest run` (unit + function, mocked Supabase: R1–R21, AP9, K4–K6);
  2. **DB gate** DB1–DB13 on local Postgres;
  3. Playwright E2E with mocked `/api/*` and mocked Supabase, A1–A16 and A20–A24, plus axe on every auth screen state (AX1–AX12);
  4. **secret and key leak scan** (K1–K3, S2) of repo, `public/` and build output;
  5. **env and config lint** (K4, K5): only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as Supabase env names, no `*.netlify.app` wildcard, deny list has the D7 additions and the shared-UI, `_headers`/`_redirects`, manifest, `tests/helpers/**` and `vitest.config.*` entries, matched case-insensitively;
  6. **no real Supabase, Google or secret key in CI** (a job that sees `SUPABASE_*` secret-style variables fails);
  7. nightly, not blocking: live TheMealDB smoke test with key `1`, approval flow on the sandbox repo, A21 against `netlify dev`;
  8. manual per-release list above.
- Every bug fix adds a failing test first. For auth and RLS, write the escalation test (DB4, DB8, DB10, R8, R11, R12) before the code is accepted. Never skip or disable a test to get green.
