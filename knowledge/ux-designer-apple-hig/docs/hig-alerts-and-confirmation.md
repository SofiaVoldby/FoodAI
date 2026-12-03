# Apple HIG: Alerts (and confirming important actions)

**Source:** https://developer.apple.com/design/human-interface-guidelines/alerts (read 2026-12-03; page changed February 2, 2024). Quotes are verbatim.

## When to alert

- *"Use alerts sparingly."* They interrupt the current task.
- *"Avoid using an alert merely to provide information."* Prefer showing it in context (Apple's example: Mail's connection indicator).
- *"Avoid displaying alerts for common, undoable actions, even when they're destructive."* Alert for **uncommon destructive actions that can't be undone**.
- *"Avoid showing an alert when your app starts."* If there's a problem at startup (e.g. no network), *"show cached or placeholder data and a nonintrusive label that describes the problem."*

## Copy

- *"In all alert copy, be direct, and use a neutral, approachable tone."* Don't be oblique or accusatory, and don't hide how serious it is.
- *"Write a title that clearly and succinctly describes the situation."* Avoid titles like "Error" or "Error 329347 occurred"; don't wrap past two lines. Sentence → sentence case + punctuation; fragment → title case, no ending punctuation.
- *"Include informative text only if it adds value."*
- *"Avoid explaining alert buttons."*

## Buttons

- *"Create succinct, logical button titles."* One or two words describing the result, verbs preferred.
- *"Avoid using OK as the default button title unless the alert is purely informational."* Use specific verbs ("Delete", "Convert").
- *"Always use "Cancel" to title a button that cancels the alert's action."* Never make Cancel the default.
- *"Place buttons where people expect."* Most likely choice on the trailing side (or top of a stack); Cancel on the leading side (or bottom).
- *"Use the destructive style to identify a button that performs a destructive action people didn't deliberately choose."* If the person deliberately chose the action, the confirm button keeps the normal style.
- *"If you want to encourage people to read an alert and not just automatically press Return to dismiss it, avoid making any button the default button."*
- Provide other ways to cancel: Esc / Command-Period on a keyboard.
- iOS: use an **action sheet** for choices related to an intentional action; avoid alerts that scroll.

## FoodAI application

| Situation | Pattern |
|---|---|
| Approve and commit to `main` (deliberate, hard to undo, deploys) | Confirmation dialog. Title "Commit 2 files to main?" Message lists files + "Netlify will deploy this change." Buttons: **Cancel** (leading) · **Commit** (trailing, normal style, *not* default so Return doesn't fire it). Esc cancels |
| Reject a proposal (undoable: agent can propose again) | No alert; show an inline "Rejected · Undo" status |
| Remove a pantry chip | No alert; inline Undo toast |
| Search failed | Inline message in the results area + Retry button (not a modal) |
| Offline at launch | Show saved recipes + a small "You're offline" label (not an alert) |
| Login wrong password | Inline error under the field ("That password didn't work. Try again.") |
