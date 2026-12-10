# Netlify Blobs

**Source:** https://docs.netlify.com/build/data-and-storage/netlify-blobs/ (read 2026-12-03)

## API (package `@netlify/blobs`)

```ts
import { getStore } from "@netlify/blobs";
const jobs = getStore({ name: "jobs", consistency: "strong" });

await jobs.setJSON("job/abc", { status: "queued" });
const job = await jobs.get("job/abc", { type: "json" });                 // null if missing
const { data, etag } = await jobs.getWithMetadata("job/abc", { type: "json" }) ?? {};
const r = await jobs.setJSON("job/abc", next, { onlyIfMatch: etag });     // r.modified === false if someone else wrote first
await jobs.setJSON("lock/x", {}, { onlyIfNew: true });                    // atomic create
await jobs.delete("job/abc");
const { blobs } = await jobs.list({ prefix: "job/" });
```

## Consistency

- Default is **eventual**: *"Updates and deletions are guaranteed to be propagated to all edge locations within 60 seconds."*
- **Strong** consistency per store or per read, *"with the cost of slower reads"*. FoodAI uses strong for `jobs`, `proposals`, `usage` — anything that drives a decision.

## Conditional writes

- `onlyIfNew: true` → write only if the key doesn't exist.
- `onlyIfMatch: etag` → compare-and-swap; returns `{ modified: false }` instead of overwriting.
- Use CAS for counters (daily caps) and state transitions (proposal `pending → approved` **before** calling GitHub, so a double click can't commit twice).

## Limits

| Thing | Limit |
|---|---|
| Key | ≤ 600 bytes |
| Store name | ≤ 64 bytes, must not contain `:` |
| Metadata | ≤ 2 KB |
| Object size | ⚠️ see docs (large; FoodAI values are tiny) |

## FoodAI stores

| Store | Keys | Value |
|---|---|---|
| `jobs` | `job/{id}` | `{status, agent, promptRef, progress[], attempt, proposalId?}` |
| `proposals` | `proposal/{id}` | `{status, baseSha, files[], diffs[], summary}` |
| `usage` | `day/{YYYY-MM-DD}`, `session/{sid}/{window}` | counters |

`auth` (login-attempt lockouts) was removed with the console password gate (D7); Supabase rate-limits sign-in itself.

Retention: delete jobs/proposals older than 30 days (scheduled function, 30 s limit).
