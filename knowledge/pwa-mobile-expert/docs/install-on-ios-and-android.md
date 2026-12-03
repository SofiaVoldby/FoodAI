# Installing on iPhone and Android

**Sources**
- MDN, Installing and uninstalling web apps: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Installing
- MDN, `beforeinstallprompt`: https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event
- web.dev, Installation: https://web.dev/learn/pwa/installation
- web.dev, Installation prompt: https://web.dev/learn/pwa/installation-prompt

## How people install

| Platform | Browser | Steps | Result |
|---|---|---|---|
| iPhone, iOS 16.4+ | Safari, Chrome, Edge, Firefox, Orion | **Share** → **Add to Home Screen** | Home-screen web app (MDN) |
| iPhone, iOS ≤ 16.3 | Safari only | Share → Add to Home Screen | Same |
| Android | Chrome (with Google Mobile Services), Samsung Internet | Menu → **Install app**, or our in-app Install button | A real **WebAPK**: launcher, app switcher, system settings (MDN) |
| Android | Firefox, Edge, Opera, Chrome without GMS | Menu → Add to Home screen | MDN: a *"browser-badged home-screen shortcut that opens the site in the browser"* |

web.dev on iOS: *"These apps have to be added manually to the home screen using a browser share menu."* web.dev also notes that installed PWAs on iOS/iPadOS lack some capabilities such as badging and app shortcuts.

An installed PWA belongs to the browser that installed it: two installs from two browsers do not share `localStorage`.

## `beforeinstallprompt` (Chromium only)

web.dev: *"The browser fires the `beforeinstallprompt` event when it detects that your app is installable."* Pattern:

```js
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();          // stop the mini-infobar
  deferredPrompt = e;          // keep it for later
  showInstallButton();
});
installButton.addEventListener('click', async () => {
  deferredPrompt.prompt();     // may be called once per event
  const { outcome } = await deferredPrompt.userChoice; // 'accepted' | 'dismissed'
  deferredPrompt = null;
  hideInstallButton();
});
window.addEventListener('appinstalled', () => hideInstallButton());
```

- The event won't fire if the app fails the install criteria, is not installable on this device, or is already installed (web.dev).
- web.dev: show install hints in context, e.g. in a menu or after a critical user journey — not on first load.
- MDN on `beforeinstallprompt`: *"This is not supported on iOS."*

## iOS: show instructions instead

web.dev advises showing manual instructions on iOS and only when running in the browser (not standalone). FoodAI rule:
- Show a dismissible panel "Tap **Share**, then **Add to Home Screen**" only if: not standalone, `beforeinstallprompt` never fired, the device looks like iOS, and the user hasn't dismissed it (remember in `localStorage`).
- ⚠️ iOS detection is best-effort (user-agent sniffing is fragile; iPadOS can report a Mac UA). Never block features on it.

## Detecting standalone

```js
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
```
