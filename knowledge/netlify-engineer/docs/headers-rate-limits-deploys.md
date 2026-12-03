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
- FoodAI (Free): rule 1 `meals` 60/60 s; rule 2 `auth-login` 5/60 s. Everything else: auth + Blobs counters.

## Deploys

- Deploys are **atomic**: the new version goes live all at once after the build.
- Pushing to `main` (Agent Console Approve, D3) triggers a production build via continuous deployment.
- Deploy Previews per PR; roll back by publishing an earlier deploy in the UI.
