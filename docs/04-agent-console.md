# 4. Agent Console

The Agent Console is the **Agents page** of the deployed app (`/console/`). Only signed-in accounts with the `super_admin` role can use it (D7–D10, [07](07-authentication-and-roles.md)). On it a super_admin can:

1. See every agent defined in `.claude/agents/` with its **name, model and personality**.
2. **Chat** with any agent through a Netlify Function that calls the Claude API. The API key is a server-side env var.
3. Ask an agent to **propose code changes**, and **review the diff**.
4. **Approve** a proposal. Only then is it committed to GitHub `main`, which triggers a Netlify redeploy.

> Research date: 2026-12-03. Auth sections updated 2026-12-10 for Supabase Auth (D7–D11). Sources are listed below. ⚠️ marks gaps in the docs.

## 4.1 Sources

| Topic | URL |
|---|---|
| Claude Messages API | https://platform.claude.com/docs/en/api/messages |
| Models overview | https://platform.claude.com/docs/en/about-claude/models/overview |
| Tool use | https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview |
| Streaming | https://platform.claude.com/docs/en/build-with-claude/streaming |
| Rate limits (Claude API) | https://platform.claude.com/docs/en/api/rate-limits |
| GitHub: repository contents (create/update file) | https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28 |
| GitHub: Git trees (multi-file commits) | https://docs.github.com/en/rest/git/trees?apiVersion=2022-11-28 |
| GitHub: commits / refs (Git database) | https://docs.github.com/en/rest/git/commits?apiVersion=2022-11-28 · https://docs.github.com/en/rest/git/refs?apiVersion=2022-11-28 |
| GitHub: managing personal access tokens | https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens |
| Netlify functions, background, streaming, Blobs, rate limits | see [03-netlify-architecture.md](03-netlify-architecture.md) |
| Claude Code subagents | https://code.claude.com/docs/en/sub-agents |
| Claude Code skills | https://code.claude.com/docs/en/skills |
| Supabase Auth, roles, token checks | see [07-authentication-and-roles.md](07-authentication-and-roles.md) §7.1 |

---

## 4.2 Listing agents from `.claude/agents`

> The repository has **no** `.claude/agents/` folder yet. The expert agents will be created in the next phase. This section defines the contract they must follow so the console can show them.

### File format

Claude Code subagents are Markdown files with YAML frontmatter. The body is the agent's system prompt.

```markdown
---
name: recipe-matcher
description: Expert in TheMealDB data and ingredient matching logic.
model: sonnet            # sonnet | opus | haiku | fable | inherit | full model ID
tools: Read, Grep, Glob
personality: Precise, data-driven, cites TheMealDB fields.   # FoodAI-specific field
---
You are the Recipe Matcher for the What Can I Cook? app...
```

* Only `name` and `description` are required. Claude Code also reads optional fields such as `tools`, `model`, `effort`, `skills` (skills preloaded at startup) and `color` (verified against the subagents docs, 2026-12-03).
* **"Personality" is not a standard Claude Code field.** Decided (D6): use a custom `personality:` frontmatter field. The subagents docs confirm Claude Code *"ignores a field it doesn't recognize without reporting an error"*. If it's missing, the console shows `description`.

### Build-time manifest (no file system reads at runtime)

`scripts/build-agents-manifest.mjs` runs as the Netlify build command. It:

* parses each `.claude/agents/*.md` file,
* validates the fields,
* maps the model alias to a Claude API model ID,
* writes `netlify/functions/_generated/agents.json`: `[{ name, description, personality, modelAlias, modelId, systemPrompt }]`.

`agents.mts` (`GET /api/agents`, `super_admin` only) returns everything **except** `systemPrompt`. System prompts stay server-side.

### Model alias → Claude API model ID

From the models overview, current IDs on 2026-12-03:

| Alias in agent file | API model ID |
|---|---|
| `opus` / `inherit` / missing | `claude-opus-5-5` |
| `fable` | `claude-fable-5-2` |
| `sonnet` | `claude-sonnet-5-5` |
| `haiku` | `claude-haiku-5-5` |
| A full ID (e.g. `claude-opus-5-5`) | Used as-is if it is in an allow-list of IDs |

Keep this table in one file (`_lib/models.ts`) so it is easy to update when new models ship.

---

## 4.3 Calling Claude from Netlify Functions

Use the official TypeScript SDK `@anthropic-ai/sdk`. `new Anthropic()` reads `ANTHROPIC_API_KEY` from `process.env`.

### Chat (streaming function, ≤60 s)

```ts
// netlify/functions/agent-chat.mts  (sketch)
import Anthropic from "@anthropic-ai/sdk";
const client = new Anthropic({ timeout: 50_000, maxRetries: 1 }); // stay inside Netlify's 60 s

export default async (req: Request, context: Context) => {
  const admin = await requireRole(req, "super_admin");          // 401 no/invalid token, 403 not super_admin (doc 07 §7.7)
  const agent = getAgent(context.params.name);                  // 404 if unknown
  const { messages } = validateChatBody(await req.json());     // ≤ 20 turns, ≤ 8k chars each

  const stream = client.messages.stream({
    model: agent.modelId,
    max_tokens: 4000,                    // keeps a turn well inside 60 s
    system: agent.systemPrompt,
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },    // chat: fast, cheap
    messages,
  });

  const body = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      try {
        for await (const ev of stream) {
          if (ev.type === "content_block_delta" && ev.delta.type === "text_delta")
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ text: ev.delta.text })}\n\n`));
        }
        const final = await stream.finalMessage();
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ done: true, stop_reason: final.stop_reason })}\n\n`));
      } catch (e) {
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ error: "agent_unavailable" })}\n\n`));
      } finally { controller.close(); }
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
};
export const config = { path: "/api/agents/:name/chat", method: "POST" };
```

Notes:

* **The conversation lives in the browser** (sessionStorage) and is sent with each request. The function stays stateless. Persist chats in Blobs only if needed later.
* **Check `stop_reason`.** Handle `max_tokens` with "Response was cut off. Ask the agent to continue". Handle `refusal` with "The agent declined this request". On `claude-opus-5-5` / `claude-sonnet-5-5` you can also enable server-side refusal fallbacks (beta `server-side-fallback-2026-07-01`, `fallbacks: "default"`) so a declined request is retried on another model. Decide this when implementing.
* Opus 5.5's default `effort` is `medium`. Set it explicitly: `low` for chat, `high` for change proposals.
* Never forward raw Anthropic error bodies to the browser. Log them server-side and return a generic error code.

### Change proposals (background function, ≤15 min)

`jobs-run.mts` runs a **manual tool-use loop** with two tools. Neither tool can write to GitHub.

| Tool | Input | Server behaviour |
|---|---|---|
| `read_file` | `{ path }` | Allow-list check (read list) → GitHub `GET /repos/{o}/{r}/contents/{path}?ref={baseSha}` → returns text (≤ 100 KB) |
| `propose_change` | `{ summary, files: [{ path, new_content }] }` | Allow-list check (write list) + size limits → the server computes the diff → saves the proposal to Blobs. **It never commits** |

* Use `tool_choice: {type: "auto"}`. Forced tool choice (`any`/`tool`) returns a 400 on `claude-opus-5-5`, so the system prompt tells the agent to finish by calling `propose_change`. Set `strict: true` on both tools so inputs match the schema.
* Use streaming inside the loop (`client.messages.stream(...).finalMessage()`) to avoid HTTP timeouts on long outputs. Set `max_tokens` to about 32k per turn and cap the loop at about 15 turns. Abort cleanly at about 13 minutes of wall time to stay inside Netlify's 15-minute limit.
* Append a progress entry to the job in Blobs after each turn, for example "Read public/js/search.js" or "Drafting change to 2 files".
* **The server computes the diff**, never the model: it fetches the base file at `baseCommitSha` and runs a unified diff (e.g. the `diff` npm package's `createTwoFilesPatch`) against `new_content`. What users review is exactly what will be committed.

---

## 4.4 Review and approval UI

* Each proposal shows the summary, agent name, base commit (short SHA), and a list of changed files, each with a unified diff.
* The diff is rendered as a `<table>` with `<th scope="col">` headers ("Old line", "New line", "Change"). Added and removed lines are marked with text ("+ added", "− removed") as well as colour, so the meaning doesn't depend on colour.
* Buttons: **Approve and commit** (primary), **Reject**, **Ask agent to revise** (starts a new job with the feedback).
* Approve opens a confirmation dialog listing the files and the target `main`. Focus is trapped in the dialog and Esc cancels.
* After approval: "Committed `abc1234`. Netlify is deploying", with a link to the GitHub commit.

---

## 4.5 Security design

### 4.5.1 Supabase sign-in and the `super_admin` role

The console's own password gate (`/api/auth/login`, `/api/auth/logout`, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, the `__Host-fc_session` cookie and the login lockout) is **removed** (D7). Identity is Supabase Auth. Roles live only in `public.profiles` (D8). The full security reference is [07-authentication-and-roles.md](07-authentication-and-roles.md); this section is the console summary.

* **Sign-in** happens in the browser with supabase-js (`flowType: 'pkce'`): email + password or Continue with Google. The browser sends `Authorization: Bearer <access_token>` on every `/api/*` call. No cookie carries the session.
* **Every** console function (`agents`, `agent-chat`, `jobs-*`, `proposals`) checks, in this order (D9; doc 07 §7.7.2):
  1. Not the production deploy context → `404`.
  2. State-changing request fails the Origin / `Sec-Fetch-Site` / `X-Requested-With: fetch` guard → `403`.
  3. Bearer token missing or malformed, token verification fails, or the user is anonymous → `401`. Verification is `auth.getUser(token)`. Proposed **P1** ([decisions.md](decisions.md)) keeps `getUser` for chat, jobs, approve and reject, and uses `getClaims(token)` for the console GETs, because `getUser` calls share Supabase's per-IP limit (*"30 requests per 5 minutes"*).
  4. `select role from public.profiles where id = <user id>`, read through PostgREST **with the user's own token** (RLS lets users read only their own row). No row, or role ≠ `super_admin` → `403`. Supabase unreachable → `503`. Never `200`.
  5. The role is **never cached** across requests, so demoting an admin takes effect on their next request.
* **Shared code:** `netlify/functions/_lib/auth.ts` exports `requireUser(req)` (recipe routes, D11) and `requireRole(req, 'super_admin')` (console). It is deny-listed for agents.
* **Never trusted:** `getSession()` on the server, `user_metadata`, `app_metadata`, JWT claims as a role, and request headers or bodies naming a role. Hiding the Agents page from non-admins is UX only; the functions are the gate.
* **CSRF:** bearer tokens aren't sent automatically, so classic CSRF mostly disappears. The Origin guard stays as defence in depth. XSS is now the main token-theft risk, because supabase-js keeps the session in `localStorage` (doc 07 §7.11.1, open item F5).
* **Sign-out:** the Sign out button calls `signOut({ scope: 'local' })`. supabase-js defaults to `'global'`, which signs the user out on every device. `'global'` is for incident response only. Removing an admin's access means a role change in SQL, not a secret rotation (doc 07 §7.8.3).
* **Brute force:** Supabase Auth applies its own per-IP rate limits to sign-up, sign-in, reset and token requests (doc 07 §7.9.1). The Netlify rule that guarded `/api/auth/login` now goes to `agent-chat` (§4.5.6).
* **Who is super_admin:** only accounts the lead promotes by hand with SQL in the Supabase Dashboard (D10). No function, RPC, agent or client call can change a role, and FoodAI holds no Supabase secret key. Step by step, and every escalation path with what blocks it, is in doc 07 §7.8.
* **Background job:** `jobs-run` gets no user token. It trusts the job record that `jobs-create` wrote after `requireRole`. **Approve re-checks the role with the approver's own token.**

### 4.5.2 Fine-grained GitHub token limited to this repository

Create the token at GitHub → Settings → Developer settings → Fine-grained tokens:

* **Resource owner:** `sofiavoldby`. **Repository access:** *Only select repositories* → `foodai`. The docs say: *"Each token can be further limited to only access specific repositories."*
* **Permissions:**
  * *Contents: Read and write*. This is what the docs list for "Create or update file contents" and for the Git database endpoints.
  * *Metadata: Read* is included automatically.
  * Nothing else.
* **Expiration:** set one (e.g. 90 days) and add a calendar reminder. The docs say: *"Infinite lifetimes are allowed but may be blocked by a maximum lifetime policy."*
* Store it only in Netlify env var `GITHUB_TOKEN` (production context, marked secret). The docs say: *"Treat your access tokens like passwords"* and *"Use environment variables to store your token securely."*
* The docs also say: *"If you are using a personal access token for long-lived integrations, consider using a GitHub App."* A GitHub App is a later hardening step.
* **Decided (D3, D5, [decisions.md](decisions.md)):** Approve commits **straight to `main`** using a **fine-grained PAT**. `main` must not require pull requests for this token.
* ~~⚠️ **Branch protection:**~~ (resolved by D3) if `main` requires pull requests, direct commits fail. Then either commit to a branch and open a PR (needs *Pull requests: write*), or allow this token or user to bypass the rule. Decide before implementing.

### 4.5.3 Committing an approved proposal

**Single file:** `PUT /repos/{owner}/{repo}/contents/{path}` with:

* `message`,
* `content` (base64),
* `sha` (required when updating; use the file's blob SHA from the base commit, so GitHub rejects the update with `409` if the file changed since),
* `branch: "main"`,
* `committer`.

Response codes: `200`/`201` success, `404`, `409` conflict, `422` validation. The docs warn: *"Concurrent requests with Delete endpoint will conflict, use these endpoints serially."*

**Multi-file (recommended, one atomic commit):** the Git database flow.

1. `GET /git/ref/heads/main`. If the head ≠ `baseCommitSha`, check that none of the proposal's files changed between base and head. If any did, mark the proposal `stale`.
2. `POST /git/trees` with `base_tree` = head tree and items `{path, mode:"100644", type:"blob", content}`.
3. `POST /git/commits` with `{message, tree, parents:[head]}`.
4. `PATCH /git/refs/heads/main` with `{sha, force:false}`.

The trees docs say: *"If you use this endpoint to add, delete, or modify file contents in a tree, you need to commit the tree and then update a branch to point to the commit."*

Commit message: `agent(<name>): <summary>` plus `Proposal: <id>` and `Approved-via: Agent Console`.

Use headers `Accept: application/vnd.github+json` and `X-GitHub-Api-Version: 2022-11-28`.

The push to `main` triggers the Netlify build (continuous deployment). No Netlify API token is needed.

⚠️ GitHub REST API rate limits for fine-grained PATs were **not** researched. Approval volume is low, so this is unlikely to matter.

### 4.5.4 Server-enforced allow-list of editable paths

The rules live in `_lib/allowlist.ts` and are applied **in `propose_change` and again in `approve`**. Never trust a proposal stored earlier.

```ts
const WRITE_ALLOW = ["public/**", "src/**", "docs/**", "tests/**"];        // globs
const WRITE_DENY  = [".claude/**", "netlify/**", "netlify.toml", "package.json",
                     "package-lock.json", "scripts/**", ".github/**", "**/.env*",
                     "public/sw.js",    // SW changes are high-impact: human-only edits
                     "public/*.{js,mjs,cjs}", // any script directly in public/ could be registered as a
                                              // service worker for scope "/" (Argus, B1 follow-up)
                     // D7: auth, roles and the console UI are human-only
                     "supabase/**",                            // SQL migrations, RLS, role guard
                     "public/auth/**", "public/js/auth/**",    // sign-in/up, reset, callback
                     "public/console/**", "public/js/console/**", // the UI approvals go through
                     "public/vendor/**",                       // vendored supabase-js
                     "public/_headers", "public/_redirects",   // routing + CSP (doc 07 F4)
                     "public/js/matching.js",                  // generated copy of the server module
                     "public/manifest.webmanifest",            // PWA install identity
                     // shared code and styles the auth and console pages load (Argus B1, 2026-12-12)
                     "public/js/ui.js", "public/js/app-shell.js", "public/css/**",
                     "tests/helpers/**", "vitest.config.*"];   // run automatically in CI (Argus S2)
// DENY globs match case-insensitively (Argus S4): "public/Console/x.js" is refused.
const READ_ALLOW  = [...WRITE_ALLOW, "README.md", "netlify.toml", "package.json"];
```

Path validation, in this order:

1. Must be a string of 1–200 chars, with no NUL or control characters and no backslashes.
2. Must not start with `/` or a drive letter. No `.` or `..` segments. `path.posix.normalize(p) === p`.
3. Must match an ALLOW glob and must not match a DENY glob. Deny wins.
4. Size limits: ≤ 10 files per proposal, ≤ 100 KB per file, and the content must be valid UTF-8 text.

**Why `netlify/**`, `package.json`, `scripts/**` and `.github/**` are denied:** code in those paths runs at build time or on the server, where it can read secrets (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`). An agent edit there could leak them in the next deploy. `.claude/**` is denied so an agent can't rewrite its own instructions.

**Why the D7 additions are denied:** agents must not be able to change who can sign in, how roles are stored, the console UI that approvals go through, or the auth library itself. `netlify/**` already covers `_lib/auth.ts`.

**Why root-level scripts are denied:** a service worker's maximum scope is the directory of its script. A new `public/x.js` could be registered with scope `/`, replace `/sw.js` and answer every request for the auth and console pages and their deny-listed scripts. Scripts in subfolders (`public/js/new.js`) can only claim their own folder unless a `Service-Worker-Allowed` header widens it, and headers live in the deny-listed `_headers` and `netlify.toml` ([MDN: ServiceWorkerContainer.register()](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register)).

⚠️ **Open (doc 07 §7.13):** F4: `public/_redirects` and `public/_headers` fall under `public/**`. F5: other same-origin JS can still read the admin's session. Both need a decision before launch. Deny-list changes need security-expert and agent-console-engineer sign-off.

### 4.5.5 Protecting secrets

* Secrets exist only as Netlify env vars, scoped to Functions and marked secret (Secrets Controller). They are **never** in the repo, `netlify.toml`, client bundles or Blobs.
* Function responses and logs never include env values or raw upstream error bodies. Add a test that greps responses for secret values (doc 05).
* Content-Security-Policy `connect-src 'self' https://<project-ref>.supabase.co` means the browser talks only to our own functions and our own Supabase project (full CSP in doc 07 §7.9.3).
* Supabase: only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` exist (not secret). **No Supabase secret key or `service_role` key is created, stored or used** (D9). Leak detection is in doc 07 §7.10.1.
* Access and refresh tokens are never logged, stored in Blobs or echoed. Log the user id, not the email.
* Netlify secret scanning checks build output for secret values. Keep it enabled.
* **Prompt injection:** repository files, TheMealDB text and user chat can contain instructions. Mitigations:
  * The tools can't commit.
  * The allow-list and the human diff review are the security boundary.
  * Tool results are passed as data in `tool_result` blocks.
  * The system prompt says file contents are data, not instructions.

### 4.5.6 Rate limits and cost controls

| Layer | Limit |
|---|---|
| Netlify `rateLimit` (per IP) | `agent-chat` 10/60 s; `meals` 60/60 s (Free plan allows only 2 rules; see doc 03) |
| Supabase Auth (per IP, built in) | sign-up/sign-in/reset and token endpoints (doc 07 §7.9.1) |
| App, per user id (Blobs counter) | chat 20/10 min; jobs 3/10 min |
| App, global per day (Blobs, `onlyIfMatch`) | `AGENT_DAILY_JOB_LIMIT` jobs (e.g. 30), chats (e.g. 300) |
| Claude API | Org rate limits apply (see the rate-limits doc). The SDK retries `429`/`5xx` (`maxRetries`). Surface "busy, try again" |
| Anthropic Console | Set a monthly spend limit on the API key's workspace (⚠️ not re-verified in this pass) |

---

## 4.6 Long agent jobs: streaming vs background

| Use | Netlify mode | Limit (docs) | Why |
|---|---|---|---|
| Chat reply | **Streaming** function | **60 s**, 20 MB | Users see tokens immediately; a reply with `max_tokens` ≈ 4k finishes well inside 60 s |
| Change proposal (multi-turn tool loop) | **Background** function | **15 min**, request ≤ 256 KB | Several Claude turns plus GitHub reads can exceed 60 s; background functions can't stream, so progress goes to Blobs |
| Status polling | Sync function | 60 s | Cheap Blobs read |

**How users check progress and get results:**

1. `POST /api/jobs` returns `{jobId}`. The UI shows a job card: "Queued…".
2. The UI polls `GET /api/jobs/{jobId}` every 2 s for the first 30 s, then every 5 s (stopping after 16 min).
   * The response is `{status, progress:[…], proposalId?, error?}`, read with **strong consistency**.
   * Progress lines are added to a list inside a `role="status"` region (`aria-live="polite"`), so screen readers hear "Reading public/js/search.js…".
3. When `status === "proposed"`, the UI loads `GET /api/proposals/{proposalId}` and shows the diff.
4. `failed` shows the error code and a **Retry** button (a new job).
5. A job stuck in `running` for more than 16 minutes is shown as `failed (timeout)`. A scheduled clean-up marks it.
6. Job IDs are saved in `localStorage`, so closing the tab and coming back resumes polling.

⚠️ **Unclear:** the Netlify docs don't say whether a background function that hits the 15-minute limit counts as an "error" that triggers the retry. Treat the retry as possible and keep `jobs-run` idempotent (doc 03 §3.7).

---

## 4.7 API summary

"admin" = Bearer token + `super_admin` role, checked on every request (D9). "Origin" = the Origin / `Sec-Fetch-Site` / `X-Requested-With` guard. Every console route returns `404` outside production. Full matrix: doc 07 §7.5.

| Method & path | Auth | Mode | Purpose |
|---|---|---|---|
| `GET /api/config` | public | sync | `{ supabaseUrl, supabasePublishableKey }` from env |
| `GET /api/agents` | admin | sync | List agents (no system prompts) |
| `POST /api/agents/:name/chat` | admin + Origin | streaming | Chat |
| `POST /api/jobs` | admin + Origin | sync | Start a proposal job |
| `POST /api/internal/jobs-run` | `x-job-secret` | background | Run the job |
| `GET /api/jobs/:id` | admin | sync | Poll status |
| `GET /api/proposals/:id` | admin | sync | Get diff |
| `POST /api/proposals/:id/approve` | admin + Origin (role re-checked) | sync | Re-validate → commit → deploy |
| `POST /api/proposals/:id/reject` | admin + Origin | sync | Reject |

`POST /api/auth/login` and `POST /api/auth/logout` are removed (D7). Sign-in and sign-out happen in the browser through Supabase Auth.
