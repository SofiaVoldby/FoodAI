# Worked example 3: review and approve an agent proposal (Agent Console)

Grounded in: HIG Alerts (deliberate action → normal style, no default button, Cancel on the leading side, Esc cancels), HIG Loading (show progress), D3 (Approve commits straight to `main`), `docs/04` §4.4.

## Flow

| # | State | UI | Notes |
|---|---|---|---|
| 1 | Job running | Card "frontend-engineer is working" with live steps: "Read public/js/search.js", "Drafting change to 1 file". Status region announces each step once | Person can leave and come back (job lives in Blobs) |
| 2 | Proposal ready | Summary, agent, base commit `abc1234`, file list with "+3 −1" counts; each file's diff as a table ("Old line", "New line", "Change": "added"/"removed" in words) | Diff is computed by the server: what you read is what gets committed |
| 3 | Decide | Three buttons, in this order: **Ask Agent to Revise** · **Reject** · **Approve** (tint, trailing) | Reject is undoable (agent can propose again) → no confirmation |
| 4 | Confirm | Dialog title "Commit 1 file to main?"; message "public/js/search.js — Netlify will deploy this change." Buttons **Cancel** (leading) · **Commit** (trailing, normal style). **No default button**; Esc = Cancel; focus starts on Cancel | Deliberate action → not destructive style (HIG); no default so Return doesn't commit by reflex |
| 5 | Committing | Commit button shows a spinner and "Committing…"; dialog stays open; buttons disabled | Prevents double submit; server also guards with `onlyIfMatch` |
| 6 | Done | Dialog closes; focus returns to the proposal heading; status "Committed abc5678. Netlify is deploying." with a link to the commit | Inline status, not an alert (HIG: avoid info-only alerts) |
| 6b | Stale | Inline message "This proposal is out of date — someone changed these files after the agent read them." + **Ask Agent to Revise** | Never overwrite newer work |

## Accessibility checks for this flow
- Dialog is `<dialog>` + `showModal()`; title is the dialog's accessible name.
- Diff table has column headers; change type is text, not colour only.
- Every button is ≥ 44×44 pt and keyboard reachable in the order above.
