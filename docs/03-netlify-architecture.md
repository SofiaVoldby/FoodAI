# 3. Netlify architecture

This file proposes a static Netlify site plus Netlify Functions. It also decides how recipe requests reach TheMealDB, lists the environment variables, and explains how Netlify Blobs store agent jobs and proposed changes.

> Research date: 2026-12-03. Netlify docs were read as Markdown (append `.md` to any docs.netlify.com URL).

## 3.1 Sources

| Topic | URL |
|---|---|
| Functions overview | https://docs.netlify.com/build/functions/overview/ |
| Functions API (handler, `Context`, `Config`, streaming, `rateLimit`) | https://docs.netlify.com/build/functions/api/ |
| Functions configuration (**default limits table**, routing) | https://docs.netlify.com/build/functions/configuration/ |
| Background Functions | https://docs.netlify.com/build/functions/background-functions/ |
| Environment variables and functions | https://docs.netlify.com/build/functions/environment-variables/ |
| Environment variables overview | https://docs.netlify.com/build/environment-variables/overview/ |
| Secrets Controller | https://docs.netlify.com/build/environment-variables/secrets-controller/ |
| Netlify Blobs | https://docs.netlify.com/build/data-and-storage/netlify-blobs/ |
| Rate limiting | https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/ |
| Deploy overview (atomic deploys, contexts) | https://docs.netlify.com/deploy/deploy-overview/ |

---

## 3.2 Function limits (from the configuration docs)

| Setting | Default | Configurable? |
|---|---|---|
| **Synchronous execution limit** | **60 seconds** | No |
| **Scheduled execution limit** | 30 seconds | No |
| **Background execution limit** | **15 minutes** | No |
| Buffered request/response payload | 6 MB (binary bodies are base64, so about 4.5 MB in practice) | No |
| **Streamed response payload** | **20 MB** | No |
| **Background request/response payload** | **256 KB** | No |
| Memory | 1024 MB | Yes |
| Region | `cmh` (US East, Ohio) | Yes (Pro+) |

More details from the docs:

* **Streaming functions** return a `ReadableStream` body. *"Streaming functions have a 60-second execution limit and a 20 MB response size limit."*
* **Background functions** (`config.background: true`) respond `202` immediately and run *"up to 15 minutes"*. *"If function invocation returns an error, a retry happens after one minute. If it fails again, another retry happens two minutes later."* *"Background functions don't support response streaming because they don't return responses."*
* Background functions are available on credit-based Free, Personal and Pro plans, and on Enterprise.
* `context.waitUntil()` extends work after the response, but still within the function's execution limit.

---

## 3.3 Should recipe requests go browser → TheMealDB, or through a function?

**Decision: through a function (`/api/meals/*`).**

| Factor | Direct from browser | Via Netlify Function |
|---|---|---|
| Key exposure | The key is in the URL path (`/api/json/v1/{KEY}/…`). Any production key would be public | Key stays in `MEALDB_API_KEY`, server-side only |
| Licensing | Fine with test key `1` in development; not acceptable for a public launch (see doc 01) | Works with the supporter key |
| CORS | **Not documented** by TheMealDB (flagged in doc 01) | Not relevant (server-to-server) |
| Rate limiting our users | None | `config.rateLimit` per IP |
| Response validation and normalisation | In every client | Once, in the function |
| Caching | Browser and service worker only | Also HTTP caching headers we control |
| Cost | Free | Function invocations (small) |

The proxy is an **allow-list, not an open relay**. It accepts only these routes:

```
GET /api/meals/search?s=<1..60 chars>
GET /api/meals/filter?i=<ingredient>[,<ingredient>...]   (multi only when MEALDB_TIER=premium)
GET /api/meals/filter?c=<category> | ?a=<area>
GET /api/meals/lookup?i=<digits>
GET /api/meals/categories
GET /api/meals/list?type=c|a|i
GET /api/meals/random
```

Any other parameter returns `400`. The function builds the upstream URL itself and URL-encodes inputs.

Netlify also documents a redirect-based proxy with rate limiting (`[[redirects]] … status = 200` plus `[redirects.rate_limit]`). We **don't** use it, because the key would have to appear in the `to` URL in `netlify.toml`. That file is committed, and env vars declared there aren't available to functions.

---

## 3.4 Proposed layout

```
/
├─ public/                       # static site (publish directory)
│  ├─ index.html  recipe.html  console.html
│  ├─ manifest.webmanifest  sw.js  offline.html
│  ├─ icons/  screenshots/
│  └─ js/ css/
├─ netlify/functions/
│  ├─ meals.mts                  # GET  /api/meals/*            (sync, rate-limited)
│  ├─ auth-login.mts             # POST /api/auth/login         (sync, rate-limited)
│  ├─ auth-logout.mts            # POST /api/auth/logout
│  ├─ agents.mts                 # GET  /api/agents             (auth)
│  ├─ agent-chat.mts             # POST /api/agents/:name/chat  (auth, STREAMING ≤60 s)
│  ├─ jobs-create.mts            # POST /api/jobs               (auth) → enqueue
│  ├─ jobs-run.mts               # POST /api/internal/jobs-run, background: true (internal secret) ≤15 min
│  ├─ jobs-status.mts            # GET  /api/jobs/:id           (auth) → poll
│  ├─ proposals.mts              # GET  /api/proposals/:id, POST …/approve, …/reject (auth)
│  └─ _lib/  auth.ts  allowlist.ts  github.ts  claude.ts  mealdb.ts  blobs.ts
├─ scripts/build-agents-manifest.mjs   # parses .claude/agents/*.md → netlify/functions/_generated/agents.json
├─ .claude/agents/*.md
├─ netlify.toml
└─ docs/
```

`netlify.toml` (sketch):

```toml
[build]
  publish = "public"
  command = "node scripts/build-agents-manifest.mjs"

[[headers]]
  for = "/manifest.webmanifest"
  [headers.values]
    Content-Type = "application/manifest+json"

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; img-src 'self' https://www.themealdb.com data:; connect-src 'self'; frame-ancestors 'none'"
    Referrer-Policy = "strict-origin-when-cross-origin"
    X-Content-Type-Options = "nosniff"
```

Routing uses each function's `config.path`. The docs say: *"When you set a custom `path`, the function is only available at that path - not at the default `/.netlify/functions/<name>` URL."*

---

## 3.5 Environment variables

Netlify facts that shape this design:

* Variables reach functions through `process.env.NAME`. On Pro and above, the variable's **scope must include Functions**.
* *"Environment variables declared in a Netlify configuration file (`netlify.toml`) are not available to serverless functions."* Set them in the UI, CLI or API.
* *"To apply updated environment variable values, create a new deploy."*
* The **Secrets Controller** lets us mark variables as secret: write-only, set per explicit deploy context, and scanned for in repository code and build output.

| Variable | Used by | Secret? | Notes |
|---|---|---|---|
| `MEALDB_API_KEY` | `meals` | ✅ (once it's the paid key) | `1` in dev / Deploy Previews; supporter key in production context |
| `MEALDB_TIER` | `meals` | ❌ | `free` or `premium`; switches v1 single-ingredient vs v2 multi-ingredient |
| `ANTHROPIC_API_KEY` | `agent-chat`, `jobs-run` | ✅ | Claude API key |
| `GITHUB_TOKEN` | `proposals` (approve), `jobs-run` (read files) | ✅ | Fine-grained PAT, **only** `sofiavoldby/foodai`, Contents read/write |
| `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | `proposals`, `jobs-run` | ❌ | `sofiavoldby`, `foodai`, `main` |
| `CONSOLE_PASSWORD_HASH` | `auth-login` | ✅ | scrypt hash + salt, never the plain password |
| `SESSION_SECRET` | all auth'd functions | ✅ | ≥32 random bytes; HMAC key for session cookies |
| `JOB_INVOKE_SECRET` | `jobs-create` → `jobs-run` | ✅ | Shared secret so only our own function can start background jobs |
| `AGENT_DAILY_JOB_LIMIT` | `jobs-create` | ❌ | Spending cap, e.g. `30` |

Read-only variables available at runtime: `URL`, `SITE_NAME`, `SITE_ID`.

⚠️ **Unclear: AI Gateway.** On credit-based plans Netlify *"automatically set[s]"* environment variables for common AI providers, *"unless you want to provide your own API keys."* The docs we read don't say exactly which variable names are set, or how a user-defined `ANTHROPIC_API_KEY` interacts with them. **Decision:** set our own `ANTHROPIC_API_KEY` explicitly, then verify in a Deploy Preview that requests are billed to our Anthropic account (check the Claude Console usage).

⚠️ **Deploy Previews are a secrets risk.** Set the console and GitHub secrets for the **production** context only. Give Deploy Previews either no `GITHUB_TOKEN` (approval disabled) or a token for a sandbox repo.

---

## 3.6 Netlify Blobs for agent jobs and proposals

Facts from the Blobs docs:

* Key/value storage per site, organised in named **stores**. `getStore(name)` gives a site-wide store that persists across deploys.
* The default consistency is **eventual**: *"Updates and deletions are guaranteed to be propagated to all edge locations within 60 seconds."* You can opt into **strong** consistency per store or per read, *"with the cost of slower reads"*.
* *"If multiple write calls to the same key are issued, the last write wins."*
* Conditional writes: `set(key, value, { onlyIfNew })` and `{ onlyIfMatch: etag }` give atomic create and compare-and-swap.
* Limits: store names ≤ 64 bytes, no `:`; keys ≤ 600 bytes, must not start with `/`; object ≤ 5 GB; metadata ≤ 2 KB.
* Security advice: *"Do not allow incoming requests for arbitrary keys … scope your keys with something that callers cannot tamper with."* Blobs are encrypted at rest and in transit.
* Site-wide stores default to region `us-east-2` unless `region` is passed.

### Stores and keys

| Store (`consistency: "strong"`) | Key | Value |
|---|---|---|
| `agent-jobs` | `job/{uuid}` | `{ id, agent, prompt, status: "queued"\|"running"\|"proposed"\|"failed"\|"done", progress: [{t, msg}], createdAt, updatedAt, attempt, proposalId?, error? }` |
| `proposals` | `proposal/{uuid}` | `{ id, jobId, agent, summary, baseCommitSha, files: [{ path, baseBlobSha\|null, newContent }], diff, status: "pending"\|"approved"\|"rejected"\|"stale"\|"committed", commitSha?, decidedAt? }` |
| `usage` | `day/{YYYY-MM-DD}` | `{ jobs: n, chats: n }`, updated with `onlyIfMatch` for a race-safe daily cap |
| `login-attempts` | `ip/{sha256(ip+salt)}` | Failed-attempt counter and lock-until time (backup for the per-IP rate limit) |

* **Keys are always server-generated** (`crypto.randomUUID()`), so callers can't choose arbitrary keys. Validate the `:id` path parameter as a UUID before reading.
* **Use strong consistency** for job status and proposal reads. Otherwise a poll could return stale status for up to 60 s, or an approval could act on an outdated record.
* **Make approval idempotent:** move `pending → approved` with `onlyIfMatch` on the proposal's ETag *before* calling GitHub, so a double click can't create two commits.
* **Retention:** delete jobs and proposals older than 30 days. A scheduled function (30 s limit) or the Blobs UI works for this.

---

## 3.7 Request flows

### Recipes

```
Browser ──GET /api/meals/filter?i=chicken──▶ meals.mts ──▶ themealdb.com/api/json/v1/$KEY/filter.php?i=chicken
        ◀──── validated JSON + Cache-Control ────────────┘
```

### Agent chat (short, streamed)

```
console.html ──POST /api/agents/chef/chat (cookie)──▶ agent-chat.mts
   verify session → rate limit → stream Claude Messages API → pipe text deltas as SSE ──▶ browser (≤60 s)
```

### Agent change proposal (long, background)

```
1 POST /api/jobs {agent, prompt}        → jobs-create: auth, daily cap, Blobs set job(queued),
                                          fetch(`${process.env.URL}/api/internal/jobs-run`, {headers:{x-job-secret}}) → 202
                                          ← {jobId}
2 jobs-run (background, ≤15 min)        → status=running; Claude tool loop (read_file / propose_change);
                                          append progress; on finish: Blobs set proposal(pending), job=proposed
3 GET /api/jobs/:id  (poll every 2–5 s) → {status, progress[], proposalId?}
4 GET /api/proposals/:id                → {summary, diff, files[]}
5 POST /api/proposals/:id/approve       → auth + CSRF check → re-check allow-list → CAS pending→approved
                                          → GitHub commit to main → Netlify builds & deploys automatically
```

Netlify deploys are atomic: the new version goes live all at once when the build finishes. Redeploying on push assumes the site is linked to the GitHub repo with continuous deployment on `main`.

⚠️ **Background function retries:** a failed run is retried after 1 and 2 minutes. `jobs-run` must be **idempotent**. At start it reads the job, exits if the status is not `queued` or `running`, and increments `attempt`.

⚠️ **Payload limit:** a background function request is ≤ **256 KB**. Pass only `{jobId}` and keep the prompt in Blobs.

---

## 3.8 Rate limiting

Netlify code-based rules (`config.rateLimit`) are aggregated per **domain and IP**, enforced *"up to 10 seconds"* after the threshold, and return `429` or rewrite the request.

The number of code-based rules is limited by plan:

| Plan | Code-based rules per project |
|---|---|
| Free / Starter / Personal | **2** |
| Pro / Enterprise | 5 |
| Enterprise with HP Edge | 100 |

On the **Free plan we only get 2 rules.** Proposed use:

1. `meals.mts`: 60 requests / 60 s per IP.
2. `auth-login.mts`: 5 requests / 60 s per IP. Back it with the Blobs lockout counter in 3.6.

The Claude-calling functions (`agent-chat`, `jobs-create`) are protected by authentication plus the **Blobs daily cap** (`AGENT_DAILY_JOB_LIMIT`) and a per-session counter. On Pro, add rule 3 for `agent-chat` (10 / 60 s) and rule 4 for `jobs-create` (3 / 60 s).

Window size maximum is 180 s (from the edge-function example in the docs). *"Rate limits for functions cannot be defined in the `netlify.toml` configuration file."*

---

## 3.9 Open questions / flags

> **Decided (D4, [decisions.md](decisions.md)):** stay on the **Netlify Free plan** for now. Use the 2 rate-limit rules for `meals` and `auth-login`. Env var scopes aren't available, so secrets are visible to builds as well as functions: keep secret scanning on and never print env values at build time.


1. **Plan choice:** the Free plan's 2 rate-limit rules and the missing env var scopes (scopes are Pro+) are tight for the Agent Console. Pro is worth considering before launch.
2. **Cookies on `*.netlify.app`:** `netlify.app` is on the Public Suffix List. Host-only cookies work, but cookies can't be shared across subdomains. Use host-only cookies (no `Domain` attribute).
3. **Deploy contexts:** decide whether Deploy Previews get the console at all. Recommended: console functions return `404` unless `context.deploy.context === "production"`. The `Context` object exposes the deploy context. The build-time `CONTEXT` variable is **not** in the list of variables available to functions at runtime.
