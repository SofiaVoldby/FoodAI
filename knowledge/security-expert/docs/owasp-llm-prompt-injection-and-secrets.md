# OWASP: LLM prompt injection and secrets management

**Sources**
- LLM Prompt Injection Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html
- Secrets Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
- OWASP Top 10 for LLM Applications (LLM01 Prompt Injection): https://genai.owasp.org/llmrisk/llm01-prompt-injection/

Read 2026-12-03. Points are paraphrased from the cheat sheets.

## Prompt injection

- **Direct injection:** malicious instructions typed by the user. **Indirect injection:** instructions hidden in content the model reads (repo files, TheMealDB text, web pages).
- Defences listed: input validation; **structured prompts that separate instructions from data**; output monitoring/validation; **human-in-the-loop for high-risk actions**; **least privilege** for whatever the model can call.
- Limitations listed: filters miss injections hidden by encoding or language tricks; keyword filters give false positives and negatives; normalisation does not remove the risk from invisible or look-alike characters. **Conclusion: you can't filter your way out — design so a fully hijacked model still can't do damage.**

### How FoodAI applies it (Agent Console)

| OWASP defence | FoodAI control |
|---|---|
| Least privilege | Tools are `read_file` and `propose_change` only; neither commits. The PAT is limited to one repo, Contents only |
| Separate instructions from data | File contents go back as `tool_result` blocks; the system prompt says file contents are data |
| Output validation | Every proposed path re-checked against the allow/deny list in `propose_change` **and** again at Approve; size and file-count caps; server computes the diff |
| Human in the loop | Nothing reaches `main` without a person reading the diff and clicking Approve |
| Blast-radius limits | Deny list covers code that runs with secrets (`netlify/**`, `scripts/**`, `package*.json`, `.github/**`), the agents' own instructions (`.claude/**`), and since D7 auth and the console: `supabase/**`, `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**`, `public/vendor/**`. Since 2026-12-12: `**/_headers`, `**/_redirects`, `public/manifest.webmanifest`, `public/js/matching.js`, the shared `public/js/ui.js`, `public/js/app-shell.js` and `public/css/**` the auth and console pages load, `tests/helpers/**`, `vitest.config.*`, and any `.js`/`.mjs`/`.cjs` directly in `public/` (service-worker scope). All deny rules are case-insensitive |
| Output monitoring | Risk flags next to the diff, including invisible bidi and zero-width characters (Trojan Source) and Cache Storage writes. Flags inform the reviewer; they are not a filter (see Limitations above) |

## Secrets management

- Least privilege for every secret; rotate static credentials; set explicit expiry where supported.
- Keep secrets out of source control; scan for them before commit and in CI.
- Environment variables can leak through process listings, child processes, crash dumps and logs — OWASP prefers a secrets manager when one is available. On Netlify Free we use env vars (the only option) and compensate: functions-only scope where possible, never log env values, test responses for leaks, keep Netlify secret scanning on.
- Alert on unusual use (e.g. GitHub token used outside approvals — watch the repo's commit log for unexpected `agent(...)` commits).

FoodAI secrets (names only): `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `MEALDB_API_KEY`, `JOB_INVOKE_SECRET`. `SESSION_SECRET` and `CONSOLE_PASSWORD_HASH` were removed with D7. `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are not secret. No Supabase secret or `service_role` key may exist (docs/07 §7.10). The Google client secret lives only in the Supabase Dashboard.
