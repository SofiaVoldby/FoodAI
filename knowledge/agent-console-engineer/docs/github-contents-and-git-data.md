# GitHub REST: file contents and Git data (commits, trees, refs)

**Sources**
- Repository contents: https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28
- Git trees: https://docs.github.com/en/rest/git/trees?apiVersion=2022-11-28
- Git commits: https://docs.github.com/en/rest/git/commits?apiVersion=2022-11-28
- Git references: https://docs.github.com/en/rest/git/refs?apiVersion=2022-11-28
- Fine-grained PATs: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- Decisions D3 (Approve commits straight to `main`) and D5 (fine-grained PAT): `docs/decisions.md`

## Headers on every call

```
Authorization: Bearer ${GITHUB_TOKEN}
Accept: application/vnd.github+json
X-GitHub-Api-Version: 2022-11-28
```

Token: fine-grained PAT, **Only select repositories** → `sofiavoldby/foodai`, **Contents: Read and write** (Metadata read is automatic). Nothing else.

## Read a file

`GET /repos/{owner}/{repo}/contents/{path}?ref={sha}` → `{ type: "file", sha, size, encoding: "base64", content }`. Decode with `Buffer.from(content, "base64")`. Pin `ref` to the proposal's base commit so the diff and the read agree. Files 1–100 MB only work with the raw/object media types; FoodAI caps files at 100 KB anyway.

## Single-file write

`PUT /repos/{owner}/{repo}/contents/{path}` body `{ message, content (base64), sha, branch, committer? }`.
- `sha` is **required when updating** — the blob SHA you based the change on; a mismatch → **409**.
- Responses: 200 updated, 201 created, 404, 409 conflict, 422 validation.
- Docs: *"Concurrent requests with Delete endpoint will conflict, use these endpoints serially."*

## Multi-file atomic commit (FoodAI's Approve)

1. `GET /repos/{o}/{r}/git/ref/heads/main` → `object.sha` = current head.
2. If head ≠ `baseCommitSha`, compare base…head; if any proposed path changed, mark the proposal **stale** (don't overwrite someone else's change).
3. `GET /repos/{o}/{r}/git/commits/{head}` → `tree.sha`.
4. `POST /repos/{o}/{r}/git/trees` `{ base_tree: <head tree sha>, tree: [{ path, mode: "100644", type: "blob", content }] }` → new tree `sha`. Trees docs: *"If you use this endpoint to add, delete, or modify file contents in a tree, you need to commit the tree and then update a branch to point to the commit."*
5. `POST /repos/{o}/{r}/git/commits` `{ message, tree, parents: [head] }` → commit `sha`.
6. `PATCH /repos/{o}/{r}/git/refs/heads/main` `{ sha, force: false }`. A non-fast-forward (someone pushed meanwhile) fails with **422** — re-run the stale check, never `force: true`.

Commit message: `agent(<name>): <summary>` + blank line + `Proposal: <id>` + `Approved-via: Agent Console`.

The push to `main` triggers Netlify continuous deployment — no Netlify token needed.

⚠️ GitHub REST rate limits for fine-grained PATs were not researched; approval volume is tiny.
