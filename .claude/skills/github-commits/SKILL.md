---
name: github-commits
description: "Committing approved Agent Console proposals to GitHub from Netlify Functions with a fine-grained PAT: contents API, Git trees/commits/refs, conflicts and stale detection. Use when writing or reviewing the approve flow or repo reads."
---
# GitHub REST API & commits

Sources: docs.github.com/en/rest/repos/contents · /rest/git/trees · /rest/git/commits · /rest/git/refs (docs/04 §4.5.2–4.5.3)

- D3: commits go **straight to `main`**. D5: **fine-grained PAT**, only `sofiavoldby/foodai`, *Contents: read & write* (+ Metadata read), with an expiry. Env var `GITHUB_TOKEN`, production only.
- Headers: `Authorization: Bearer $GITHUB_TOKEN`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`.
- Read: `GET /repos/{o}/{r}/contents/{path}?ref={sha}` (≤ 1 MB fully supported).
- Atomic multi-file commit:
  1. `GET /git/ref/heads/main` → head.
  2. If head ≠ `baseCommitSha` and any proposal file changed between them → mark the proposal **stale** and stop.
  3. `POST /git/trees` `{ base_tree, tree:[{path, mode:"100644", type:"blob", content}] }`.
  4. `POST /git/commits` `{ message, tree, parents:[head] }`.
  5. `PATCH /git/refs/heads/main` `{ sha, force:false }`.
- Single file alternative: `PUT /contents/{path}` with `sha` (409 on conflict). Don't run in parallel with delete.
- Commit message: `agent(<name>): <summary>` + `Proposal: <id>` + `Approved-via: Agent Console`.
- Errors: 401/403 → "GitHub token invalid or expired" (no token details). 409/422 → stale/conflict.
