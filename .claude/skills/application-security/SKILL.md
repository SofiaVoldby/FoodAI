---
name: application-security
description: "FoodAI security rules: threat model, input validation, CSP, path allow-list for agent edits, prompt-injection defence and safe error handling. Use when reviewing any change, especially functions, config and the Agent Console."
---
# Application security

## Threats to design against
Leaked secrets (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`), unauthorized console use, malicious or injected agent edits, cost abuse, XSS from API data, open proxying.

## Agent edit allow-list (`_lib/allowlist.ts`, checked in `propose_change` **and again** at approve)
- WRITE_ALLOW: `public/**`, `src/**`, `docs/**`, `tests/**`
- WRITE_DENY (deny wins): `.claude/**`, `netlify/**`, `netlify.toml`, `package.json`, `package-lock.json`, `scripts/**`, `.github/**`, `**/.env*`, `public/sw.js`
- Path rules:
  - 1–200 chars, no NUL, control characters or backslash;
  - not absolute; no `.`/`..` segments; `posix.normalize(p) === p`.
- Size rules: ≤ 10 files per proposal, ≤ 100 KB per file, UTF-8 text only.
- Why: code under build or server paths can read secrets.

## Always
- Validate every input (length, charset, enum). Allow-list proxy routes and parameters.
- CSP: `default-src 'self'; img-src 'self' https://www.themealdb.com data:; connect-src 'self'; frame-ancestors 'none'`.
- No `innerHTML` with data. Escape everything.
- Generic client errors. Details only in server logs, never env values.
- Prompt injection: tools can't commit, a human reviews the server-computed diff, and file contents are treated as data.
- Agents propose, humans approve: nothing reaches `main` without the Approve click (D3).
