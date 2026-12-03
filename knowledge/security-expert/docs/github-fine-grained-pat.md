# GitHub fine-grained personal access tokens

**Sources**
- Managing your personal access tokens: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- Permissions required for fine-grained PATs: https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
- Decision D5: `docs/decisions.md`

## What the docs say

- Fine-grained PATs *"have several security advantages over personal access tokens (classic), but also have limitations that may prevent you from using them in every scenario."*
- *"Each token can be further limited to only access specific repositories."*
- Each token gets specific permissions instead of broad classic scopes.
- Expiry: *"Infinite lifetimes are allowed but may be blocked by a maximum lifetime policy set by your organization or enterprise owner."* → always set an expiry.
- Organisation owners can require approval for fine-grained tokens that access org resources (not our case: the repo is user-owned).
- Known gap: a single fine-grained token can't access multiple organisations at once.
- *"Treat your access tokens like passwords."* GitHub also recommends a GitHub App for long-lived integrations.

## Creating the FoodAI token (from the doc's steps)

Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token:
1. Name `foodai-agent-console`, set an **expiration** (e.g. 90 days) and a reminder to rotate.
2. Resource owner: `sofiavoldby`.
3. Repository access: **Only select repositories** → `foodai`.
4. Permissions: **Contents: Read and write** (Metadata: read is added automatically). Nothing else.
5. Store only in Netlify env var `GITHUB_TOKEN`; never paste it in chat, code, issues or logs.

## Review checks

- [ ] Token scope is exactly one repo, Contents R/W.
- [ ] Expiry set; rotation documented.
- [ ] `main` has no rule that requires PRs for this token (D3), but history can't be force-pushed (`force: false` in code).
- [ ] Token used only by the approve function and repo reads; never sent to the browser.
- [ ] Revoke immediately if it appears anywhere public (GitHub secret scanning may also alert).
