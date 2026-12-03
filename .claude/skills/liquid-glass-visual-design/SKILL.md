---
name: liquid-glass-visual-design
description: "Apple-inspired Liquid Glass visual style for FoodAI: translucent materials, type, colour tokens, icons and motion that keep WCAG contrast. Use when creating or reviewing visual design, CSS tokens or icons."
---
# Visual design (Liquid Glass style)

- Materials: translucent layers (`backdrop-filter: blur(...) saturate(...)` with a solid `background-color` fallback via `@supports`), soft highlights, rounded continuous corners, layered depth. Use glass for chrome (nav bars, sheets, chips), **not** behind body text.
- Readability first: text on glass must meet **4.5:1** (3:1 for large text). Add a tint or scrim so contrast holds over any recipe photo. Test on light, dark and busy images.
- Type: system font stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`), clear scale (e.g. 34/28/22/17/15/13), rem units.
- Colour tokens (CSS custom properties) for light and dark: `--bg`, `--surface-glass`, `--text`, `--text-secondary`, `--accent`, `--have`, `--missing`, `--focus`. Have/Missing are never shown by colour alone.
- Icons: simple line icons with text labels or `aria-label`. App icons 192/512 + maskable with safe-zone padding.
- Motion: short, purposeful transitions (≤ 250 ms). Everything is disabled or reduced under `prefers-reduced-motion`.
- Focus ring visible on glass (≥ 3:1 against neighbours).
- Original styling inspired by Apple's design language. Don't copy Apple's assets, icons or trademarks.
