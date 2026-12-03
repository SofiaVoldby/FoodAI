# Apple HIG: colour and typography

**Sources**
- Color: https://developer.apple.com/design/human-interface-guidelines/color
- Typography: https://developer.apple.com/design/human-interface-guidelines/typography
- Dark Mode: https://developer.apple.com/design/human-interface-guidelines/dark-mode
- Accessibility: https://developer.apple.com/design/human-interface-guidelines/accessibility

Read 2026-12-03; paraphrased unless quoted.

## Colour

- Don't use the same colour to mean different things.
- Don't rely on colour alone to show interactivity, status or essential information (FoodAI: "Have"/"Missing" text, "+ added"/"− removed" in diffs).
- Make every colour work in **light, dark and increased-contrast** appearances; test in different lighting and on different devices.
- Don't redefine the meaning of semantic system colours.
- On Liquid Glass, apply colour **sparingly** — reserve tint for elements that truly need emphasis, such as the primary action.
- Accessibility page: aim for **4.5:1** contrast for text up to 17 pt and **3:1** for 18 pt+ or bold — which matches WCAG AA closely enough that we use WCAG as the rule.

## Typography (iOS default text styles at the Large size)

| Style | Size (pt) | Weight |
|---|---|---|
| Large Title | 34 | Regular |
| Title 1 | 28 | Regular |
| Title 2 | 22 | Regular |
| Title 3 | 20 | Regular |
| Headline | 17 | Semibold |
| Body | 17 | Regular |
| Callout | 16 | Regular |
| Subhead | 15 | Regular |
| Footnote | 13 | Regular |
| Caption 1 | 12 | Regular |
| Caption 2 | 11 | Regular |

- **Avoid light weights** (Ultralight, Thin, Light) for body text; use Regular, Medium, Semibold or Bold.
- Support Dynamic Type: keep hierarchy as sizes grow; allow ~200% text size without loss.
- System font: SF Pro on iOS. On the web use `font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` — it picks SF on Apple devices. Don't ship SF font files (licensing).
- Web mapping: CSS `px` ≈ iOS `pt` at 1×; sizes in `rem` so browser text-size settings scale them.
