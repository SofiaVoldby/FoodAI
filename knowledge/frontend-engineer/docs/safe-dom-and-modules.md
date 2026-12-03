# Safe DOM, dialogs, modules and images

**Sources**
- MDN `Node.textContent` (security note vs `innerHTML`): https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent
- MDN `Element.innerHTML` security considerations: https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML#security_considerations
- MDN `<dialog>`: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog
- MDN JavaScript modules: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules
- MDN Responsive images (`srcset`/`sizes`): https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images

## Text, never HTML, from APIs or models

TheMealDB fields, agent replies and diffs are untrusted. Build nodes with `document.createElement` and set `textContent`. MDN warns that `innerHTML` with untrusted input is an XSS risk. Links: set `href` only after checking the scheme is `https:` (e.g. `strYoutube`, `strSource`).

## `<dialog>` for Approve

`dialog.showModal()` makes the rest of the page inert, moves focus into the dialog, and Esc closes it (fires `cancel`). On close, return focus to the button that opened it. Use `<form method="dialog">` for the Cancel button.

## Modules without a framework

`<script type="module" src="/js/app.js">` — modules are deferred, strict, and scoped. Use relative or root-absolute import paths with the `.js` extension. No bundler is required for the MVP.

## Images

`<img src="{thumb}/medium" srcset="{thumb}/small 200w, {thumb}/medium 350w, {thumb}/large 500w" sizes="(max-width: 600px) 100vw, 350px" width="350" height="350" loading="lazy" alt="…">` — set `width`/`height` to avoid layout shift; `alt=""` on cards whose link text already names the meal.

## Touch and focus

- Controls ≥ 44×44 pt (Apple HIG). Visible `:focus-visible` outline with 3:1 contrast (WCAG 1.4.11).
- Respect `prefers-reduced-motion` and `prefers-color-scheme`.
