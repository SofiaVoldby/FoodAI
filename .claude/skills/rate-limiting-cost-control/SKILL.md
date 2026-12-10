---
name: rate-limiting-cost-control
description: "Rate limits and spend caps for FoodAI on the Netlify Free plan: the 2 code-based rules, Blobs counters, daily caps and handling upstream 429s. Use when adding endpoints that cost money or can be abused."
---
# Rate limiting & cost control

- Netlify Free (D4): **2 code-based rules** per project, aggregated per IP + domain, enforced within about 10 s:
  1. `meals`: `rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip","domain"] }`
  2. `agent-chat`: `{ windowLimit: 10, windowSize: 60, aggregateBy: ["ip","domain"] }` (took the slot freed by `auth-login`, removed by D7)
- Sign-up, sign-in and password reset are limited by Supabase Auth itself, not by us: per IP, sign-ups/sign-ins 30 per 5 min and token requests 150 per 5 min; reset 1 per 60 s per user; the built-in email sender allows 2 emails per hour (https://supabase.com/docs/guides/auth/rate-limits). Production needs custom SMTP (https://supabase.com/docs/guides/deployment/going-into-prod).
- Rules go in the function's `config`, not `netlify.toml`. Check the deploy log (post-processing) that they're valid.
- Claude endpoints are protected by app counters in Blobs (`usage` store, `onlyIfMatch` CAS):
  - per user (Supabase user id from `requireRole`): chat 20 / 10 min, jobs 3 / 10 min;
  - per day: `AGENT_DAILY_JOB_LIMIT` jobs (~30), chats (~300) → `429 daily_limit`.
- Upstream: TheMealDB 429 → `503` + `Retry-After`. Claude 429/529 → "agent busy" (SDK `maxRetries` 1–2). GitHub limits are not researched (low volume).
- Set a monthly spend limit for the Anthropic API key in the Claude Console.
