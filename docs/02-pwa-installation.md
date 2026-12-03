# 2. PWA installation and offline use

This file covers what makes **What Can I Cook?** installable on iPhone and Android, how users install it, what works offline, and when a native wrapper would be needed.

> Research date: 2026-12-03. Sources are MDN pages. Quotes are taken directly from them.

## 2.1 Sources

| Topic | URL |
|---|---|
| Making PWAs installable (requirements, browser support) | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable |
| Installing and uninstalling web apps (user flows) | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Installing |
| Web app manifest reference | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest |
| Caching strategies | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching |
| Service Worker API | https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API |
| `beforeinstallprompt` | https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event |

---

## 2.2 Installability requirements

### Manifest (required)

MDN: *"For a web app to be a PWA it must be installable, and for it to be installable it must include a manifest."* *"If the PWA has more than one page, every page must reference the manifest."*

Chromium browsers (Chrome, Samsung Internet, Edge) **require** these members:

* `name` or `short_name`
* `icons`, which *"must contain a 192px and a 512px icon"*
* `start_url`
* `display` and/or `display_override`
* `prefer_related_applications` must be `false` or not present

Proposed `public/manifest.webmanifest`. MDN recommends the `.webmanifest` extension and the `application/manifest+json` MIME type.

```json
{
  "id": "/",
  "name": "What Can I Cook?",
  "short_name": "Cook",
  "description": "Find recipes using ingredients you already have.",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#1f6f43",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "screenshots": [
    { "src": "/screenshots/home-narrow.png", "sizes": "1080x1920", "type": "image/png", "form_factor": "narrow", "label": "Search by ingredient" }
  ]
}
```

* Link it on **every** HTML page: `<link rel="manifest" href="/manifest.webmanifest">`.
* MDN: `description` and `screenshots` are shown in the install prompt *"on Android only"*.
* Netlify must serve the file with `Content-Type: application/manifest+json`. Set this with a `[[headers]]` rule in `netlify.toml`.

### HTTPS (required)

MDN: *"For a PWA to be installable it must be served using the `https` protocol, or from a local development environment using `localhost` or `127.0.0.1`."* Netlify serves every site over HTTPS, so production and Deploy Previews meet this. `netlify dev` on `localhost` also works.

### Service worker (not required for installation, required for offline)

MDN: *"While not a requirement for a PWA to be installable, many PWAs use service workers to provide an offline experience."* We ship one because offline access to saved recipes is a product goal.

### Icons

* 192×192 and 512×512 PNG (required by Chromium).
* A separate `"purpose": "maskable"` 512 icon, so Android launchers can crop it without clipping the logo. Keep the logo inside the central safe zone.
* ⚠️ **Unclear:** the MDN pages we read don't say which icon iOS uses for the home screen. Common practice is to also add `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">`. Verify this on a real iPhone (see test plan 5.4).

---

## 2.3 How users install the app

From MDN's "Browser support" and "Installing" sections:

| Platform | Browser | How to install | Result |
|---|---|---|---|
| **iPhone, iOS 16.4+** | Safari, Chrome, Edge, Firefox, Orion | **Share** button → **Add to Home Screen** | Installed PWA; listed in App Library. Removing the icon deletes the PWA |
| iPhone, iOS ≤ 16.3 | Safari only | Share → Add to Home Screen | Same |
| **Android** | Chrome (devices with Google Mobile Services), Samsung Internet (Samsung devices) | Browser menu → **Install app** (or the in-app Install button, see below) | Real **WebAPK**: appears in the launcher, app switcher and system settings |
| Android | Firefox, Edge, Opera, Chrome without GMS | Menu → Add to Home screen | *"browser-badged home-screen shortcut that opens the site in the browser"*, not a full install |
| Desktop | Chrome/Edge | Install icon in the address bar | Standalone window |
| Desktop | Safari 17+ (macOS Sonoma) | File → Add to Dock | Standalone window |
| Desktop | Firefox | Not supported without an extension | — |

### In-app Install button

* On Chromium, listen for `beforeinstallprompt`, call `preventDefault()`, show our own **Install** button, and call `event.prompt()` when the user clicks it.
* MDN: *"This is not supported on iOS."* On iOS, show a dismissible help panel instead: "Tap Share, then Add to Home Screen". Show the panel only when `beforeinstallprompt` never fired and the device looks like iOS. Hide it when the app is already running standalone (`matchMedia('(display-mode: standalone)').matches`). Treat iOS detection as best-effort: user-agent sniffing is fragile, and the MDN pages we read don't define a reliable test.

### Other details

* An installed PWA belongs to the browser that installed it. Two installs from two browsers are separate apps with **no shared data**. Pantry and favourites in `localStorage` therefore don't carry over between them. Mention this in help text.
* Chrome (desktop and Android) and Safari (desktop) also let users install *any* site as an app. Meeting the criteria above makes the browser actively *promote* the install.

---

## 2.4 Service worker and offline behaviour

### Strategy per resource type (based on MDN "Caching")

| Resource | Strategy | Cache name |
|---|---|---|
| App shell: `index.html`, CSS, JS, icons, offline page, placeholder image | **Precache at `install`**, cache-first | `shell-v{N}` |
| `GET /api/meals/lookup?i=…` (recipe detail) | **Stale-while-revalidate** | `recipes-v1` |
| `GET /api/meals/categories`, `/list` | Stale-while-revalidate | `lists-v1` |
| `GET /api/meals/filter`, `/search` | **Network-first**, fall back to cache, then an "offline" JSON error | `queries-v1` (capped at about 50 entries) |
| Meal images (`www.themealdb.com/images/...`) | Cache-first with an entry cap (about 60) | `images-v1` |
| `/api/agent/*`, `/api/auth/*`, all non-GET | **Never cached** (network only) | — |

* **Versioning:** bump `shell-vN` on each deploy and delete old caches in the `activate` event, as MDN recommends.
* **Updates:** the new service worker waits, then the UI shows a toast: "A new version is available. Reload". The toast uses `role="status"`.

### What users can do offline

* ✅ Open the app from the home screen (app shell is precached).
* ✅ View any recipe they opened before. Recipes they ⭐ save are pinned in the cache and are not evicted by the cap.
* ✅ See and edit their pantry list (`localStorage`).
* ✅ Repeat a recent search (cached results), with a banner saying it may be out of date.
* ❌ New ingredient or name searches, category browsing that was never loaded, and the Agent Console. Show a clear offline message, not a blank screen.

### ⚠️ Unclear / caveats

1. **Cross-origin images.** If TheMealDB image responses lack CORS headers, the service worker stores them as *opaque* responses. Browsers may count opaque responses against storage quota at an inflated size, and their status can't be checked. Option: proxy images through a function too (costs more function invocations). Decide after checking real headers.
2. **Storage quota and eviction** differ by browser, and iOS is the most aggressive. We did not find exact numbers in the MDN pages we read. Use `navigator.storage.persist()` on a best-effort basis and design for possible eviction.
3. iOS limits on service worker background behaviour were not covered by the pages we read. MVP does not depend on background sync or push.

---

## 2.5 When would a native wrapper (e.g. Capacitor) be needed?

The PWA alone covers the MVP: search, browse, view, save and offline viewing. Consider a wrapper such as Capacitor, PWABuilder or a Trusted Web Activity only if one of these becomes a requirement:

| Need | Why a PWA is not enough |
|---|---|
| Listing in the **Apple App Store** | iOS users can only install the PWA from the browser Share menu. MDN lists PWABuilder as a way to package for the iOS App Store, Google Play and Microsoft Store |
| Being found through app-store search | Same |
| Native APIs the web doesn't offer (deep OS integration, some sensors, background tasks on iOS) | Not available to web apps, especially on iOS |
| An in-app install prompt on iOS | `beforeinstallprompt` is not supported on iOS |

**Licensing impact:** publishing to an app store with TheMealDB **requires** a paid supporter key (terms: *"You cannot publish apps to an appstore unless you are a paid subscriber"*). Store packaging would also need its own review against Apple and Google policies (not researched here).

**Recommendation:** ship as a PWA. Revisit a wrapper only if store distribution becomes a business goal.
