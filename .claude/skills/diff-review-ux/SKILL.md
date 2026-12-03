---
name: diff-review-ux
description: "Server-computed diffs and the accessible review/approve UI for Agent Console proposals. Use when building or changing how proposals are generated, displayed, approved, rejected or revised."
---
# Diff generation & review UX

- **The server computes the diff**, never the model: fetch each base file at `baseCommitSha`, then `createTwoFilesPatch` (npm `diff`) against `new_content`. Store it with the proposal. What users review is exactly what gets committed.
- Proposal view: summary, agent, short base SHA, changed-file list, one unified diff per file.
- Diff table: `<table>` with `<th scope="col">` (Old line, New line, Change). Each row says "added", "removed" or "unchanged" in text, with colour only as an extra cue (contrast ≥ 4.5:1).
- Actions:
  - **Approve and commit** opens a `<dialog>` (`showModal`) listing the files and target `main`. Esc cancels, and focus returns to the button.
  - **Reject**.
  - **Ask agent to revise** starts a new job with the feedback.
- States: pending, approved (committing…), committed (link to commit), rejected, stale ("main changed; ask the agent to redo"), failed.
- Approval is idempotent (CAS `pending→approved` before calling GitHub). Disable the button while working.
- Announce outcomes in the page's `role="status"` region; use `role="alert"` only for failures.
