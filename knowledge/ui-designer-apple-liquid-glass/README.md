# Knowledge: ui-designer-apple-liquid-glass (Sable)

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/hig-materials-and-liquid-glass.md](docs/hig-materials-and-liquid-glass.md) | What Liquid Glass is, where it belongs (controls/navigation, not content), variants, legibility, dimming, accessibility settings — and how we approximate it on the web |
| [docs/hig-color-typography.md](docs/hig-color-typography.md) | HIG colour rules, contrast, the iOS text-style scale and weights |
| [docs/wcag-contrast-for-glass.md](docs/wcag-contrast-for-glass.md) | WCAG 2.2 contrast thresholds and how to check text on a translucent surface |
| [examples/tokens.css](examples/tokens.css) | Light/dark colour, type and material tokens |
| [examples/01-contrast-check.mjs](examples/01-contrast-check.mjs) | Checks every text/UI token pair, including glass over the worst-case backdrop |
| [examples/glass.css](examples/glass.css) + [examples/02-glass-fallbacks.e2e.mjs](examples/02-glass-fallbacks.e2e.mjs) | A glass toolbar with fallbacks for no `backdrop-filter`, Reduce Transparency, Increase Contrast and Reduce Motion, verified in Chromium |

Run: `node examples/01-contrast-check.mjs` (no deps); `node examples/02-glass-fallbacks.e2e.mjs` needs `playwright`.
