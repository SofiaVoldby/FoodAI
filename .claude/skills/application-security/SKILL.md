---
name: application-security
description: "FoodAI security rules: threat model, input validation, CSP, path allow-list for agent edits, prompt-injection defence and safe error handling. Use when reviewing any change, especially functions, config and the Agent Console."
---
# Application security

## Threats to design against
Leaked secrets (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`; a Supabase secret key must never exist), privilege escalation to `super_admin`, token theft by XSS (supabase-js keeps the session in `localStorage`), unauthorized console use, malicious or injected agent edits, cost abuse, XSS from API data, open proxying.

## Agent edit allow-list (`_lib/allowlist.ts`, checked in `propose_change` **and again** at approve)
- WRITE_ALLOW: `public/**`, `src/**`, `docs/**`, `tests/**`
- WRITE_DENY (deny wins; **every pattern is matched case-insensitively**, so `public/Console/x.js` is denied too):
  - `.claude/**`, `netlify/**`, `netlify.toml`, `package.json`, `package-lock.json`, `scripts/**`, `.github/**`, `**/.env*`;
  - `public/sw.js`, any `.js`/`.mjs`/`.cjs` file directly in `public/` (root-scope service worker), `public/manifest.webmanifest`, `**/_headers`, `**/_redirects` (Netlify reads the last two from the publish dir: routing and CSP), `public/js/matching.js` (generated copy of the server's matching module);
  - D7: `supabase/**`, `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**`, `public/vendor/**` (agents can't change login, the console UI they are approved through, the auth library or role SQL);
  - shared UI the auth and console pages load: `public/js/ui.js`, `public/js/app-shell.js`, `public/css/**`;
  - run automatically in CI and locally, next to env vars: `tests/helpers/**`, `vitest.config.*`.
- WRITE_ALLOW stays case-sensitive (it only narrows). READ has its own list (`**/.env*` denied).
- Path rules:
  - 1–200 chars, no NUL, control characters or backslash;
  - not absolute; no `.`/`..` segments; `posix.normalize(p) === p`.
- Size rules: ≤ 10 files per proposal, ≤ 100 KB per file, UTF-8 text only.
- Why: code under build or server paths can read secrets.

## Always
- Validate every input (length, charset, enum). Allow-list proxy routes and parameters.
- CSP: `default-src 'self'; img-src 'self' https://www.themealdb.com data:; connect-src 'self' https://<project-ref>.supabase.co; frame-ancestors 'none'` (`img-src` adds `https://lh3.googleusercontent.com` only if Google avatars are shown).
- Auth (D7–D9): every protected function verifies the bearer token and re-reads the role from `public.profiles` on every request (auth-sessions, supabase-auth, row-level-security skills). Keep the Origin check on state-changing console requests as defence in depth.
- No `innerHTML` with data. Escape everything.
- Generic client errors. Details only in server logs, never env values.
- Prompt injection: tools can't commit, a human reviews the server-computed diff, and file contents are treated as data.
- Agents propose, humans approve: nothing reaches `main` without the Approve click (D3).
