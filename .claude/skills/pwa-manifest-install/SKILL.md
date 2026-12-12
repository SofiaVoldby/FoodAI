---
name: pwa-manifest-install
description: "PWA installability for FoodAI on iPhone and Android: manifest members, icons, HTTPS, install prompts and iOS Add-to-Home-Screen help. Use when changing the manifest, icons or install UI."
---
# PWA manifest, icons & install

Sources: MDN "Making PWAs installable", "Installing", "Web app manifest" (docs/02)

- Chromium requires: `name`/`short_name`, `icons` with **192 and 512** px, `start_url`, `display` (we use `standalone`), and `prefer_related_applications` false or absent.
- Also set `id`, `scope`, `description`, `theme_color`, `background_color`, a maskable 512 icon, and `screenshots` (shown on Android only).
- File `public/manifest.webmanifest`, served as `application/manifest+json`. Link it from **every** page. It is on the Agent Console deny list (install identity: `id`, `start_url`, `scope`): humans change it through Git.
- HTTPS required (Netlify provides it; `localhost` is OK).
- Android: Chrome (GMS) and Samsung Internet install a **WebAPK**. Others add a browser-badged shortcut. Use `beforeinstallprompt` → `preventDefault()` → our Install button → `prompt()`.
- iOS 16.4+: Share → **Add to Home Screen** in Safari, Chrome, Edge, Firefox or Orion. **No `beforeinstallprompt` on iOS**, so show a dismissible help panel instead. Hide it when `matchMedia('(display-mode: standalone)').matches`.
- Add `apple-touch-icon` (180 px) and verify on a real iPhone (the MDN pages don't cover it).
- An install belongs to the browser it was made in. Data isn't shared between browsers.
- A native wrapper is only needed for app stores, which need the paid TheMealDB key (out of scope).
