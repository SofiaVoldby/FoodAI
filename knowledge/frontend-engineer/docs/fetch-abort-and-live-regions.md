# Fetch, aborting requests, and announcing changes

**Sources**
- MDN Using Fetch: https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch
- MDN `AbortController`: https://developer.mozilla.org/en-US/docs/Web/API/AbortController
- MDN `AbortSignal.timeout()`: https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static
- MDN `AbortSignal.any()`: https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static
- MDN ARIA live regions: https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions
- MDN `aria-busy`: https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-busy

## Fetch

- `fetch()` only rejects on network failure or abort. **An HTTP 404/500 resolves** — check `response.ok` / `response.status` yourself.
- `await res.json()` throws on a non-JSON body; catch it.
- Our API is same-origin (`/api/...`), so no CORS and the CSP `connect-src 'self'` holds.

## Aborting

- `const c = new AbortController(); fetch(url, { signal: c.signal }); c.abort();` → the fetch rejects with an `AbortError` `DOMException`.
- `AbortSignal.timeout(ms)` aborts with a `TimeoutError` `DOMException`.
- `AbortSignal.any([a, b])` aborts when either does — combine "user typed again" with a timeout.
- Pattern for search-as-you-type: debounce ~250 ms, abort the previous request when a new one starts, and ignore `AbortError` (it isn't a user-facing error).

## Live regions

- MDN: live regions *"need to exist in the DOM prior to updates"* — render `<div role="status" aria-live="polite">` at page load and change its text later.
- `role="status"` is polite (implicit `aria-live="polite"`); `role="alert"` is assertive — use only for errors after a user action. Don't add `aria-live` to `role="alert"` (double announcements in some browsers).
- Set `aria-busy="true"` on the region being rebuilt, then `false`, so screen readers wait for the final content.
- Streaming chat: keep the message container `aria-live="off"` while tokens arrive; announce "Agent replied" once.
