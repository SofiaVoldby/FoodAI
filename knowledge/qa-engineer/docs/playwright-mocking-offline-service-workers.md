# Playwright: mocking APIs, offline, service workers

**Sources**
- Mock APIs: https://playwright.dev/docs/mock
- Network: https://playwright.dev/docs/network
- Service workers: https://playwright.dev/docs/service-workers
- `browserContext.setOffline`: https://playwright.dev/docs/api/class-browsercontext#browser-context-set-offline

Read 2026-12-03; snippets are from the docs.

## Mock a route

```js
await page.route('*/**/api/v1/fruits', async route => {
  const json = [{ name: 'Strawberry', id: 21 }];
  await route.fulfill({ json });
});
```

Modify a real response:

```js
await page.route('*/**/api/v1/fruits', async route => {
  const response = await route.fetch();
  const json = await response.json();
  json.push({ name: 'Loquat', id: 100 });
  await route.fulfill({ response, json });
});
```

Errors: `route.fulfill({ status: 503, json: {...} })`, or `route.abort('failed')` / `route.abort('timedout')` for network failures.

Replay a recorded HAR: `await page.routeFromHAR('./hars/fruit.har', { url: '*/**/api/v1/fruits', update: false })` — `update: true` records it first.

Register routes **before** `page.goto`. Use `context.route` to cover every page in a context.

## Offline

`await context.setOffline(true)` emulates no network for the whole context (also `offline: true` in context options). Turn it back with `setOffline(false)`.

## Service workers

- *"Service workers are only supported on Chromium-based browsers."*
- Tests are more predictable with SWs off: `browser.newContext({ serviceWorkers: 'block' })` (or `use: { serviceWorkers: 'block' }` in config). **Block for search/console tests; allow only in the offline/PWA spec.**
- Requests made by a service worker are reported on the **BrowserContext** (`request`, `response`, `requestfinished`, `requestfailed`); `context.route` can intercept them (`route.request().serviceWorker()` tells you). `page.route` does **not** see SW-originated requests.
- Wait for control before testing offline:

```js
await page.evaluate(async () => {
  const registration = await window.navigator.serviceWorker.getRegistration();
  if (registration.active?.state === 'activated') return;
  await new Promise(resolve => window.navigator.serviceWorker.addEventListener('controllerchange', resolve));
});
```

(Our example waits for `navigator.serviceWorker.ready` and then for `controller`, which is needed on the very first load.)

## FoodAI rules

- No real network in CI: mock `/api/*` with `route.fulfill` using the recorded TheMealDB fixtures.
- Run with `--trace off` by default; turn traces on only to debug a failure.
