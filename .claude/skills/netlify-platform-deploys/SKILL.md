---
name: netlify-platform-deploys
description: "Netlify site config and deploys for FoodAI: netlify.toml, headers, deploy contexts, Deploy Previews, continuous deployment from main and rollbacks. Use when changing netlify.toml or anything about builds and deploys."
---
# Netlify platform & deploys

- Plan: **Free** (D4). Site is linked to GitHub `sofiavoldby/foodai` with continuous deployment: each push to `main` makes an **atomic** production deploy.
- `netlify.toml`: `[build] publish = "public"`, `command = "node scripts/build-agents-manifest.mjs"`; `[[headers]]` for CSP, `X-Content-Type-Options`, `Referrer-Policy`, and `Content-Type: application/manifest+json` on `/manifest.webmanifest`.
- Deploy contexts: production, deploy-preview, branch-deploy. Console functions return `404` unless `context.deploy.context === "production"`. Secrets are set for production only.
- Env var changes take effect only after a **new deploy**.
- Rollback: publish an earlier deploy in the Netlify UI. This doesn't revert `main`, so follow up with a revert commit.
- Local: `netlify dev` serves functions and Blobs on localhost (HTTPS not needed for PWA testing there).
- `netlify.app` is on the Public Suffix List: use host-only cookies.
