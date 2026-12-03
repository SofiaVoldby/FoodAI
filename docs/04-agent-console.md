# 4. Agent Console

The Agent Console is a password-protected page in the deployed app (`/console.html`). On it a user can:

1. See every agent defined in `.claude/agents/` with its **name, model and personality**.
2. **Chat** with any agent through a Netlify Function that calls the Claude API. The API key is a server-side env var.
3. Ask an agent to **propose code changes**, and **review the diff**.
4. **Approve** a proposal. Only then is it committed to GitHub `main`, which triggers a Netlify redeploy.

> Research date: 2026-12-03. Sources are listed below. ⚠️ marks gaps in the docs.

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

`agents.mts` (`GET /api/agents`, authenticated) returns everything **except** `systemPrompt`. System prompts stay server-side.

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
  const session = await requireSession(req, context);          // 401 if missing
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

### 4.5.1 Password gate with server-side authorization

* **Login:** `POST /api/auth/login {password}`.
  * Compare `scrypt(password, salt)` against `CONSOLE_PASSWORD_HASH` with `crypto.timingSafeEqual`.
  * On success, set a cookie with `context.cookies.set(...)`: `__Host-fc_session=<payload>.<HMAC-SHA256(SESSION_SECRET)>` with `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800` (8 h).
  * Payload: `{sid, iat, exp}`.
* **Every** console function (`agents`, `agent-chat`, `jobs-*`, `proposals`) calls `requireSession()` first and returns `401` otherwise. Hiding `console.html` or using client-side checks is **not** authorization. The static page can be public; the data and actions are not.
* **CSRF:** `SameSite=Strict`, plus checks on all `POST`s:
  * `Origin` must equal `process.env.URL` (or the deploy URL),
  * a custom header `X-Requested-With: fetch` must be present.
* **Logout** clears the cookie. Rotating `SESSION_SECRET` (and redeploying) invalidates all sessions.
* **Brute force:** Netlify `rateLimit` on `/api/auth/login` (5/min/IP) plus a Blobs lockout (10 failures → 15 min lock per hashed IP).
* **Alternative:** Netlify's own site protection ("team login protection" / password protection) puts `context.user` in front of functions. Per the API docs, `user` is `undefined` for basic password protection and only set for Netlify team login. ⚠️ Which plans offer this was not checked. The custom gate above works on every plan.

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
                     "public/sw.js"];   // SW changes are high-impact: human-only edits
const READ_ALLOW  = [...WRITE_ALLOW, "README.md", "netlify.toml", "package.json"];
```

Path validation, in this order:

1. Must be a string of 1–200 chars, with no NUL or control characters and no backslashes.
2. Must not start with `/` or a drive letter. No `.` or `..` segments. `path.posix.normalize(p) === p`.
3. Must match an ALLOW glob and must not match a DENY glob. Deny wins.
4. Size limits: ≤ 10 files per proposal, ≤ 100 KB per file, and the content must be valid UTF-8 text.

**Why `netlify/**`, `package.json`, `scripts/**` and `.github/**` are denied:** code in those paths runs at build time or on the server, where it can read secrets (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`). An agent edit there could leak them in the next deploy. `.claude/**` is denied so an agent can't rewrite its own instructions.

### 4.5.5 Protecting secrets

* Secrets exist only as Netlify env vars, scoped to Functions and marked secret (Secrets Controller). They are **never** in the repo, `netlify.toml`, client bundles or Blobs.
* Function responses and logs never include env values or raw upstream error bodies. Add a test that greps responses for secret values (doc 05).
* Content-Security-Policy `connect-src 'self'` means the browser only talks to our own functions.
* Netlify secret scanning checks build output for secret values. Keep it enabled.
* **Prompt injection:** repository files, TheMealDB text and user chat can contain instructions. Mitigations:
  * The tools can't commit.
  * The allow-list and the human diff review are the security boundary.
  * Tool results are passed as data in `tool_result` blocks.
  * The system prompt says file contents are data, not instructions.

### 4.5.6 Rate limits and cost controls

| Layer | Limit |
|---|---|
| Netlify `rateLimit` (per IP) | login 5/min; meals 60/min (Free plan allows only 2 rules; see doc 03) |
| App, per session (Blobs counter) | chat 20/10 min; jobs 3/10 min |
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

| Method & path | Auth | Mode | Purpose |
|---|---|---|---|
| `POST /api/auth/login` | — | sync | Password → session cookie |
| `POST /api/auth/logout` | session | sync | Clear cookie |
| `GET /api/agents` | session | sync | List agents (no system prompts) |
| `POST /api/agents/:name/chat` | session + CSRF | streaming | Chat |
| `POST /api/jobs` | session + CSRF | sync | Start a proposal job |
| `POST /api/internal/jobs-run` | `x-job-secret` | background | Run the job |
| `GET /api/jobs/:id` | session | sync | Poll status |
| `GET /api/proposals/:id` | session | sync | Get diff |
| `POST /api/proposals/:id/approve` | session + CSRF | sync | Re-validate → commit → deploy |
| `POST /api/proposals/:id/reject` | session + CSRF | sync | Reject |
