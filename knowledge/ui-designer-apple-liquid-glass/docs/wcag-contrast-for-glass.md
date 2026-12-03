# WCAG 2.2 contrast, applied to translucent surfaces

**Sources**
- WCAG 2.2 SC 1.4.3 Contrast (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- WCAG 2.2 SC 1.4.11 Non-text Contrast: https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- Definitions of relative luminance and contrast ratio: https://www.w3.org/TR/WCAG22/#dfn-relative-luminance · https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio

## Thresholds (AA)

| What | Ratio |
|---|---|
| Body text | **4.5:1** |
| Large text (≥ 18 pt, or ≥ 14 pt bold — about 24 px / 18.66 px bold) | **3:1** |
| UI component boundaries, focus indicators, meaningful icons | **3:1** against adjacent colours |

## Formula

Relative luminance L = 0.2126 R + 0.7152 G + 0.0722 B, where each sRGB channel c (0–1) is linearised: `c ≤ 0.04045 ? c/12.92 : ((c+0.055)/1.055)^2.4`. Contrast = (L_lighter + 0.05) / (L_darker + 0.05).

(WCAG 2.2 uses 0.04045; older WCAG text said 0.03928. For 8-bit colours both give the same result.)

## Glass rule

A translucent surface's colour depends on what is behind it. Composite the surface over the **worst-case backdrop** before measuring:

`shown = alpha × surface + (1 − alpha) × backdrop` (per sRGB channel, the way browsers blend by default).

Check text against the composite over **both** pure white and pure black (and the darkest/brightest food photo if the glass sits over images). Blur doesn't change the average colour, so it doesn't rescue contrast. If a pair fails at the worst case, raise the surface opacity — don't lower the bar.
