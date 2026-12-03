# Knowledge: pwa-mobile-expert

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/manifest-and-installability.md](docs/manifest-and-installability.md) | Manifest members, icons, HTTPS, MIME type, Chromium install criteria |
| [docs/install-on-ios-and-android.md](docs/install-on-ios-and-android.md) | How people install on iPhone and Android, `beforeinstallprompt`, iOS help, detecting standalone |
| [docs/service-worker-lifecycle-and-caching.md](docs/service-worker-lifecycle-and-caching.md) | Registration, scope, lifecycle, updates, caching strategies with code shapes, FoodAI per-route plan |
| [examples/manifest.webmanifest](examples/manifest.webmanifest) + [examples/01-validate-manifest.mjs](examples/01-validate-manifest.mjs) | A good manifest and a checker for the Chromium install criteria |
| [examples/sw.js](examples/sw.js) | A good service worker: versioned precache, network-first for searches, stale-while-revalidate for recipes, never caches console/auth |
| [examples/install-ui.js](examples/install-ui.js) | Install button on Chromium, Add to Home Screen help on iOS |
| [examples/02-offline.spec.mjs](examples/02-offline.spec.mjs) | Playwright proof: the SW precaches, serves a recipe offline, never caches `/api/agent/*`, and the install UI behaves |

Run: `node examples/01-validate-manifest.mjs` (no deps). `node examples/02-offline.spec.mjs` needs the `playwright` package and Chromium.
