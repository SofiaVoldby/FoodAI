---
name: netlify-blobs
description: "Netlify Blobs usage in FoodAI for agent jobs, proposals and usage counters: stores, keys, strong consistency and ETag compare-and-swap. Use when reading or writing Blobs."
---
# Netlify Blobs

Source: https://docs.netlify.com/build/data-and-storage/netlify-blobs/ (docs/03 §3.6)

- `getStore({ name, consistency: "strong" })` for `agent-jobs`, `proposals`, `usage`. (The `login-attempts` store is gone: D7 moved sign-in to Supabase Auth, which has its own rate limits.) The default eventual consistency can be up to 60 s stale, which is unacceptable for status and approvals.
- Keys are **server-generated** (`job/${crypto.randomUUID()}`). Validate path IDs as UUIDs. Never accept arbitrary keys from callers.
- Last write wins. Use conditional writes for state changes:
  - `set(key, v, { onlyIfNew: true })` for create;
  - `set(key, v, { onlyIfMatch: etag })` for compare-and-swap (`pending → approved`, counters). Check `modified`.
- Read with `getWithMetadata` / `get(key, { type: "json" })` and keep the `etag`.
- Limits: store name ≤ 64 bytes (no `:`), key ≤ 600 bytes and not starting with `/`, metadata ≤ 2 KB.
- Site-wide stores default to region `us-east-2`.
- Retention: delete jobs and proposals older than 30 days.
