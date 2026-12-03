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

| File | Path | Mode |
|---|---|---|
| `meals.mts` | `/api/meals/:route` | sync, rate-limited (rule 1) |
| `auth-login.mts` | `/api/auth/login` | sync, rate-limited (rule 2) |
| `agent-chat.mts` | `/api/agents/:name/chat` | streaming |
| `jobs-run.mts` | `/api/internal/jobs-run` | background, needs `JOB_INVOKE_SECRET` |
| others | `/api/agents`, `/api/jobs*`, `/api/proposals*` | sync |
