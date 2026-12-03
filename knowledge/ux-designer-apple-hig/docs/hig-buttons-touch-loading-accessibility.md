# Apple HIG: buttons, touch targets, loading, accessibility

**Sources**
- Buttons: https://developer.apple.com/design/human-interface-guidelines/buttons
- Accessibility: https://developer.apple.com/design/human-interface-guidelines/accessibility
- Loading: https://developer.apple.com/design/human-interface-guidelines/loading
- Layout: https://developer.apple.com/design/human-interface-guidelines/layout

Read 2026-12-03. Paraphrased unless quoted.

## Buttons and touch targets

- iOS/iPadOS: give every button a **hit region of at least 44×44 pt**; leave space around buttons so they're easy to tap.
- The Accessibility page gives **44×44 pt** as the default control size and about **28×28 pt** as the minimum; spacing between controls matters as much as size.
- Labels clearly say what the button does; start with a verb; title-style capitalization for button titles.
- Custom buttons need a visible **pressed state**.
- Roles: primary (the most likely action), cancel, destructive (see the Alerts note for when to use it).

## Loading (HIG "Loading")

- Page summary: *"The best content-loading experience finishes before people become aware of it."*
- Show something as soon as possible (placeholders/skeletons for cards).
- Let people do other things while content loads.
- Make it clear that content is loading and, if long, how long it might take (FoodAI agent jobs show step-by-step progress).

## Accessibility essentials

- Text contrast 4.5:1 (≤ 17 pt) and 3:1 (≥ 18 pt or bold); support larger text up to ~200%.
- Don't rely on colour alone.
- Describe the interface for VoiceOver: every control has a label; images that carry meaning have descriptions.
- Respect Reduce Motion (no parallax/large animations) and Reduce Transparency.
- Use familiar, consistent interactions; support simple gestures and always offer a tappable alternative to any gesture.

## FoodAI rules derived

- Chips: 44 pt tall; the remove "×" has its own 44×44 pt target and the label "Remove garlic".
- Primary action per screen gets the tint colour; everything else neutral.
- Loading: skeleton cards after 300 ms, never a blank screen; agent jobs show "Reading public/js/search.js…" steps.
