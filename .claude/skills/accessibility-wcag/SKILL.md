---
name: accessibility-wcag
description: "WCAG 2.2 AA requirements for FoodAI: keyboard, focus, labels, contrast, live regions for loading/errors, and screen reader testing. Use when building, designing or testing any UI."
---
# Accessibility (WCAG 2.2 AA)

Sources: W3C WCAG 2.2 Understanding 1.4.3 / 1.4.11, MDN ARIA live regions (docs/05 §5.7)

- **Keyboard:** everything reachable in a logical order, a visible focus ring, a skip link. The combobox follows the ARIA pattern (arrows, Enter, Esc). `<dialog>` traps focus and returns it on close. On route change, focus the `<h1>`.
- **Labels:** a visible `<label>` per input. `aria-label` on icon buttons ("Remove garlic", "Save recipe"). Hero image `alt` = meal name; card images `alt=""`.
- **Contrast:** text 4.5:1, large text (≥ 18 pt / 14 pt bold) 3:1, UI components and focus indicators 3:1.
- **Don't rely on colour:** Have/Missing and diff lines carry text.
- **Live regions:** a persistent `role="status"` (polite) container **present at page load**, used for "Searching…", result counts, job progress, offline and update messages. `role="alert"` only for blocking errors, never combined with `aria-live`. Use `aria-busy` while loading. Don't announce streamed tokens one by one.
- **Errors:** say what happened and what to do, with a focusable Retry.
- Respect `prefers-reduced-motion`. Text scales to 200% without loss.
- **Test:** axe in Playwright for every state, a keyboard-only pass, VoiceOver (iPhone), TalkBack (Android) and NVDA (desktop console).
