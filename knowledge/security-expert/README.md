# Knowledge: security-expert

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/owasp-sessions-csrf-passwords.md](docs/owasp-sessions-csrf-passwords.md) | OWASP guidance on session IDs and cookies, timeouts, CSRF defences, password hashing parameters |
| [docs/owasp-llm-prompt-injection-and-secrets.md](docs/owasp-llm-prompt-injection-and-secrets.md) | OWASP prompt-injection and secrets-management guidance, mapped to the Agent Console |
| [docs/github-fine-grained-pat.md](docs/github-fine-grained-pat.md) | GitHub fine-grained PATs: repository scope, permissions, expiry, limits, warnings |
| [docs/foodai-threat-checklist.md](docs/foodai-threat-checklist.md) | The review checklist that ties the sources to FoodAI's endpoints |
| [examples/01-password-and-session.mjs](examples/01-password-and-session.mjs) | scrypt password check + HMAC-signed `__Host-` session cookie, with tamper/expiry tests |
| [examples/02-csrf-origin-guard.mjs](examples/02-csrf-origin-guard.mjs) | Fetch Metadata + Origin + custom-header guard for console POSTs |
| [examples/03-secret-leak-scan.mjs](examples/03-secret-leak-scan.mjs) | A test that fails if any response or log line contains a secret value |

Run: `node examples/01-password-and-session.mjs` (and 02, 03). Node 20+, no dependencies. Paraphrased points are marked; quotes are verbatim.
