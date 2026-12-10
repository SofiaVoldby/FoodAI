# Headers, rate limits and deploys

**Sources**
- Custom headers: https://docs.netlify.com/manage/routing/headers/
- Rate limiting: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- Deploy overview: https://docs.netlify.com/deploy/deploy-overview/
- File-based configuration: https://docs.netlify.com/build/configure-builds/file-based-configuration/

## Custom headers

```toml
[[headers]]
  for = "/*"
  [headers.values]
    X-Frame-Options = "DENY"
```

- Also possible via a `_headers` file in the publish directory.
- Wildcards `*` anywhere in a segment; `:placeholders` only at the start of a segment; not both in one segment.
- Multi-value headers: a TOML multi-line string; values are joined with commas.
- **Limitation (verbatim):** *"Custom headers apply only to files Netlify serves from our own backing store. If you are proxying content to your site or dealing with a URL handled by a function or edge function such as a server-side rendered (SSR) page, custom headers won't be applied to that content. In those cases, the site being proxied to or the function should return any required headers instead."* → Every FoodAI function sets its own `cache-control`, `content-type` and security headers.
- Headers in config are global for all deploy contexts (workaround: copy a context-specific `_headers` in the build command).
- Some headers can't be overridden (e.g. `Content-Length`, `Date`, `Location`, `Set-Cookie` may be overridden by Netlify).

## Rate limiting

- Code-based rule in a function's `config.rateLimit`: `{ windowLimit, windowSize (seconds, max 180), aggregateBy: ["ip", "domain"] }`; optional `action: "rewrite"` + `to`. Default action returns **429**.
- Enforcement can lag *"up to 10 seconds"* after the threshold.
- Rules per project: **Free/Starter/Personal 2**, Pro/Enterprise 5, Enterprise with HP Edge 100. Code-based rules can't be set in `netlify.toml`.
- FoodAI (Free, D4): rule 1 `meals` 60/60 s per IP; rule 2 `agent-chat` 10/60 s per IP (took the slot freed by `auth-login`, D7). Everything else: role check + Blobs counters. Sign-up/sign-in/reset limits are Supabase's own (https://supabase.com/docs/guides/auth/rate-limits).
- `agent-chat` is `super_admin` only, so the rule is cost protection, not login protection. A rate-limit rule fires before our auth check, so unauthenticated floods to `/api/meals/*` also count against `meals`.

## Content-Security-Policy (static files)

```
default-src 'self'; img-src 'self' https://www.themealdb.com data:; connect-src 'self' https://<project-ref>.supabase.co; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
```

- `connect-src` adds exactly one external origin: the Supabase project (Auth + PostgREST). No wildcard such as `*.supabase.co`.
- `img-src` adds `https://lh3.googleusercontent.com` only if Google avatars are shown (⚠️ optional).
- supabase-js is vendored in `public/vendor/` (pinned), so `script-src` stays `'self'` (via `default-src`); no CDN.
- `<project-ref>` is a placeholder: the lead fills in the real ref in `netlify.toml`. It is not secret.

## Deploys

- Deploys are **atomic**: the new version goes live all at once after the build.
- Pushing to `main` (Agent Console Approve, D3) triggers a production build via continuous deployment.
- Deploy Previews per PR; roll back by publishing an earlier deploy in the UI.
- Supabase Auth redirect URLs: exact production `/auth/callback` and `/auth/reset` plus `http://localhost:8888/**`; **no `*.netlify.app` wildcard** (Deploy Preview hijack). So sign-in on Deploy Previews is not expected to work. Test auth locally with `netlify dev` or in production.
