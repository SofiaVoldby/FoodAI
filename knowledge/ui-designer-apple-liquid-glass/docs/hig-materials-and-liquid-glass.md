# Apple HIG: materials and Liquid Glass

**Source:** Apple Human Interface Guidelines — Materials: https://developer.apple.com/design/human-interface-guidelines/materials (read 2026-12-03). Points are paraphrased unless quoted.

## What it is

- Liquid Glass is a dynamic material used across Apple platforms that lets you present controls and navigation without hiding the content underneath.
- It forms a **distinct functional layer for controls and navigation** — tab bars, toolbars, sidebars, floating buttons — that sits above the content layer.
- **Don't use Liquid Glass in the content layer.** Overusing it distracts from the content. Use it sparingly.
- Variants: **regular** (default, adapts for legibility) and **clear** (more transparent; only over visually rich backgrounds such as photos, and may need a dimming layer).
- Dimming: when clear glass sits over bright content, add a dark dimming layer (Apple suggests about **35% opacity**); over dark content none is needed.
- Standard (non-glass) materials for the content layer: ultraThin, thin, regular, thick — thicker = more opaque = better contrast for detailed text.
- Use **vibrant** colours for text and symbols on materials to keep them legible.
- Respect the **Reduce Transparency** setting (materials become more opaque) and **Increase Contrast**.

## Translating to FoodAI (web)

Apple's material is a native rendering effect; the web can only approximate it. We call this "Apple-inspired", never a copy.

| HIG idea | FoodAI CSS |
|---|---|
| Glass only for controls/navigation | Top search bar, bottom tab bar, floating "Install" and console action bar. **Recipe cards, ingredient lists, diffs are solid surfaces.** |
| Regular variant | `background: rgb(255 255 255 / .72)` + `backdrop-filter: blur(20px) saturate(180%)` |
| Clear variant over photos | Only on the recipe hero toolbar, with a 35% dark dimming gradient under it |
| Reduce Transparency | `@media (prefers-reduced-transparency: reduce)` → opaque surface, no blur |
| Increase Contrast | `@media (prefers-contrast: more)` → opaque surface + 1px solid border |
| No `backdrop-filter` support | `@supports not (backdrop-filter: blur(1px))` → opaque surface |
| Motion | Glass highlight/shimmer only under `prefers-reduced-motion: no-preference` |

⚠️ `prefers-reduced-transparency` support varies by browser (check MDN's compatibility table: https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-transparency). The design must be legible **without** it: base glass opacity is chosen so text passes contrast over any backdrop.
