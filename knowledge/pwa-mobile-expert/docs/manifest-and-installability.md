# Manifest and installability

**Sources**
- MDN, Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- MDN, Web app manifest reference: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
- web.dev, Learn PWA — Installation: https://web.dev/learn/pwa/installation
- Netlify custom headers (to set the MIME type): https://docs.netlify.com/manage/routing/headers/

## The three requirements

1. **A manifest.** MDN: *"For a web app to be a PWA it must be installable, and for it to be installable it must include a manifest."* and *"If the PWA has more than one page, every page must reference the manifest."*
   `<link rel="manifest" href="/manifest.webmanifest">` on every HTML page.
2. **HTTPS.** MDN: *"For a PWA to be installable it must be served using the `https` protocol, or from a local development environment using `localhost` or `127.0.0.1`."* Netlify serves every site and Deploy Preview over HTTPS.
3. **Service worker: not required to install.** MDN: *"While not a requirement for a PWA to be installable, many PWAs use service workers to provide an offline experience."* FoodAI ships one for offline recipes.

## Members Chromium requires (Chrome, Edge, Samsung Internet)

| Member | Rule |
|---|---|
| `name` or `short_name` | At least one |
| `icons` | *"must contain a 192px and a 512px icon"* |
| `start_url` | Required |
| `display` and/or `display_override` | `standalone` for FoodAI |
| `prefer_related_applications` | `false` or absent |

web.dev: *"Every browser has a criterion that marks when a website or web app is a Progressive Web App and can be installable for a standalone experience."* — the list above is Chromium's; other browsers differ.

## Recommended extras

- `id` (stable identity, e.g. `"/"`), `scope`, `description`, `background_color`, `theme_color`.
- A separate `"purpose": "maskable"` 512 icon so Android launchers can crop it; keep the logo in the central safe zone.
- `screenshots` and `description` are shown in the install UI *"on Android only"* (MDN).
- ⚠️ iOS home-screen icon: the MDN pages don't say which icon iOS uses. Add `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">` and verify on a real iPhone.

## File name and MIME type

MDN recommends the `.webmanifest` extension served as `application/manifest+json`. On Netlify set it in `netlify.toml`:

```toml
[[headers]]
  for = "/manifest.webmanifest"
  [headers.values]
    Content-Type = "application/manifest+json"
```

(Netlify custom headers apply to static files only, not to function responses — see the Netlify docs above.)

## Display modes

- web.dev: *"On iOS and iPadOS, only the standalone display mode is supported."* Don't design for `fullscreen` or `minimal-ui` on iPhone.
- Detect an installed launch: `window.matchMedia('(display-mode: standalone)').matches`, and on iOS Safari also `navigator.standalone` (web.dev Installation page).
