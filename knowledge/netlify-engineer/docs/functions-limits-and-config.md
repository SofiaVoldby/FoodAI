# Netlify Functions: shape, config and limits

**Sources**
- Functions overview: https://docs.netlify.com/build/functions/overview/
- Functions API (handler, `Context`, `Config`, streaming, `rateLimit`): https://docs.netlify.com/build/functions/api/
- Functions configuration (default limits table, routing): https://docs.netlify.com/build/functions/configuration/
- Background Functions: https://docs.netlify.com/build/functions/background-functions/
- Scheduled Functions: https://docs.netlify.com/build/functions/scheduled-functions/

Read 2026-12-03 (see also `docs/03-netlify-architecture.md`).

## Handler shape (modern API)

```ts
// netlify/functions/meals.mts
import type { Config, Context } from "@netlify/functions";

export default async (req: Request, context: Context) => {
  const route = context.params.route;        // from config.path
  return Response.json({ ok: true }, { headers: { "cache-control": "public, max-age=3600" } });
};

export const config: Config = {
  path: "/api/meals/:route",
  method: "GET",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
```

- Web-standard `Request` in, `Response` out. Return a `ReadableStream` body to stream.
- Docs: *"When you set a custom `path`, the function is only available at that path - not at the default `/.netlify/functions/<name>` URL."*
- `Context` gives `cookies` (get/set/delete), `deploy.context` (`production`, `deploy-preview`, `branch-deploy`, `dev`), `ip`, `params`, `geo`, `site`, `requestId`, `waitUntil()`, `user` (Netlify Identity / team login).
- Background: `export const config = { background: true, path: ... }` (or a `-background` filename suffix). The caller gets **202** immediately.

## Limits (defaults)

| Type | Max run time | Payload |
|---|---|---|
| Synchronous | **60 s** | 6 MB buffered request/response |
| Streaming response | 60 s | 20 MB streamed |
| Background | **15 min** | 256 KB request; response ignored (202) |
| Scheduled | **30 s** | — |

- Memory 1024 MB. Default region `us-east-2` (`cmh`).
- **Background retries:** a failed background run is retried after **1 minute** and again after **2 minutes** → the handler must be idempotent (FoodAI `jobs-run` checks job status first).
- Keep long Claude work in background functions; keep chat in a streaming function with an SDK timeout under 60 s.

## FoodAI functions

Every protected function checks the bearer token **and** the role on each request (D9): `Authorization: Bearer <access_token>` → 401 if missing/invalid, 403 if the role is wrong. Console functions also return 404 unless `context.deploy.context === "production"`.

| File | Path | Mode | Role required |
|---|---|---|---|
| `config.mts` | `GET /api/config` | sync | **public** (returns `{ supabaseUrl, supabasePublishableKey }` from env) |
| `meals.mts` | `/api/meals/:route` | sync, rate-limited (rule 1: 60/60 s) | any signed-in user (`user` or `super_admin`, D11) |
| `agents.mts` | `/api/agents` | sync | `super_admin` |
| `agent-chat.mts` | `/api/agents/:name/chat` | streaming, rate-limited (rule 2: 10/60 s) | `super_admin` |
| `jobs-create.mts`, `jobs-status.mts` | `/api/jobs*` | sync | `super_admin` |
| `jobs-run.mts` | `/api/internal/jobs-run` | background | no user: needs `JOB_INVOKE_SECRET` |
| `proposals.mts` | `/api/proposals*` | sync | `super_admin` (Approve) |

- `auth-login.mts` and `auth-logout.mts` no longer exist (D7): Supabase Auth handles sign-in; the browser talks to `https://<project-ref>.supabase.co` directly.
- `config.mts` sets `cache-control: public, max-age=300` (⚠️ lead may tune); it carries no secret.
- Authenticated responses use `cache-control: private` or `no-store`, never `public` (a shared cache could serve them without the auth check). ⚠️ Edge caching of function responses is unverified.
- Shared code: `_lib/auth.ts` (`requireUser`, `requireRole`) owned by supabase-auth-engineer. Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are read.
