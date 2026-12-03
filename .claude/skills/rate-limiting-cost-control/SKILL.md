---
name: rate-limiting-cost-control
description: "Rate limits and spend caps for FoodAI on the Netlify Free plan: the 2 code-based rules, Blobs counters, daily caps and handling upstream 429s. Use when adding endpoints that cost money or can be abused."
---
# Rate limiting & cost control

- Netlify Free (D4): **2 code-based rules** per project, aggregated per IP + domain, enforced within about 10 s:
  1. `meals`: `rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip","domain"] }`
  2. `auth-login`: `{ windowLimit: 5, windowSize: 60, aggregateBy: ["ip","domain"] }`
- Rules go in the function's `config`, not `netlify.toml`. Check the deploy log (post-processing) that they're valid.
- Claude endpoints are protected by app counters in Blobs (`usage` store, `onlyIfMatch` CAS):
  - per session: chat 20 / 10 min, jobs 3 / 10 min;
  - per day: `AGENT_DAILY_JOB_LIMIT` jobs (~30), chats (~300) → `429 daily_limit`.
- Upstream: TheMealDB 429 → `503` + `Retry-After`. Claude 429/529 → "agent busy" (SDK `maxRetries` 1–2). GitHub limits are not researched (low volume).
- Set a monthly spend limit for the Anthropic API key in the Claude Console.
