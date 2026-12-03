// Worked example 3: race-safe counters and idempotent state changes with Netlify Blobs.
// API shape from https://docs.netlify.com/build/data-and-storage/netlify-blobs/ :
//   getWithMetadata(key, {type:'json'}) -> { data, etag } | null
//   setJSON(key, value, { onlyIfMatch | onlyIfNew }) -> { modified, etag }
// The in-memory store below mimics that contract so the logic can be tested offline.
// Run: node 03-blobs-daily-cap.mts
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

type WriteOpts = { onlyIfMatch?: string; onlyIfNew?: boolean };
interface JsonStore {
  getWithMetadata(key: string, opts: { type: 'json' }): Promise<{ data: any; etag: string } | null>;
  setJSON(key: string, value: unknown, opts?: WriteOpts): Promise<{ modified: boolean; etag?: string }>;
}

export function memoryStore(): JsonStore {
  const m = new Map<string, { data: string; etag: string }>();
  return {
    async getWithMetadata(key) {
      const v = m.get(key);
      await new Promise((r) => setTimeout(r, Math.random() * 3));   // network latency: the value may be stale on arrival
      return v ? { data: JSON.parse(v.data), etag: v.etag } : null;
    },
    async setJSON(key, value, opts = {}) {
      const cur = m.get(key);
      if (opts.onlyIfNew && cur) return { modified: false };
      if (opts.onlyIfMatch && cur?.etag !== opts.onlyIfMatch) return { modified: false };
      const etag = `"${randomUUID()}"`;
      m.set(key, { data: JSON.stringify(value), etag });
      return { modified: true, etag };
    },
  };
}

/** Atomically take one unit of today's budget. Returns false when the cap is reached. */
export async function takeDailyBudget(store: JsonStore, kind: 'jobs' | 'chats', limit: number, day: string): Promise<boolean> {
  const key = `day/${day}`;
  for (let attempt = 0; attempt < 20; attempt++) {
    const cur = await store.getWithMetadata(key, { type: 'json' });
    const counts = { jobs: 0, chats: 0, ...(cur?.data ?? {}) };
    if (counts[kind] >= limit) return false;
    counts[kind] += 1;
    const res = cur
      ? await store.setJSON(key, counts, { onlyIfMatch: cur.etag })
      : await store.setJSON(key, counts, { onlyIfNew: true });
    if (res.modified) return true;
    // Someone else wrote first: back off with jitter, then re-read and retry.
    await new Promise((r) => setTimeout(r, Math.random() * 10 * (attempt + 1)));
  }
  throw new Error('usage counter contention');
}

/** pending -> approved exactly once, BEFORE calling GitHub, so a double click can't commit twice. */
export async function claimApproval(store: JsonStore, id: string): Promise<boolean> {
  const cur = await store.getWithMetadata(`proposal/${id}`, { type: 'json' });
  if (!cur || cur.data.status !== 'pending') return false;
  return (await store.setJSON(`proposal/${id}`, { ...cur.data, status: 'approved' }, { onlyIfMatch: cur.etag })).modified;
}

// ---- Proof ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const usage = memoryStore();
  const results = await Promise.all(Array.from({ length: 50 }, () => takeDailyBudget(usage, 'jobs', 30, '2026-12-03')));
  assert.equal(results.filter(Boolean).length, 30, 'exactly the limit succeeds under 50 concurrent requests');
  assert.equal((await usage.getWithMetadata('day/2026-12-03', { type: 'json' }))!.data.jobs, 30);
  assert.equal(await takeDailyBudget(usage, 'chats', 300, '2026-12-03'), true, 'separate counter per kind');

  // A naive read-modify-write without onlyIfMatch loses updates:
  const naive = memoryStore();
  await Promise.all(Array.from({ length: 50 }, async () => {
    const cur = await naive.getWithMetadata('n', { type: 'json' });
    await naive.setJSON('n', (cur?.data ?? 0) + 1);
  }));
  const naiveCount = (await naive.getWithMetadata('n', { type: 'json' }))!.data;
  assert.ok(naiveCount < 50, `naive counter lost updates (${naiveCount}/50)`);

  const proposals = memoryStore();
  await proposals.setJSON('proposal/p1', { status: 'pending' });
  const clicks = await Promise.all([claimApproval(proposals, 'p1'), claimApproval(proposals, 'p1'), claimApproval(proposals, 'p1')]);
  assert.deepEqual(clicks.filter(Boolean).length, 1, 'only one approval wins');
  console.log(`OK CAS daily cap holds at 30/50 concurrent; naive counter reached only ${naiveCount}/50; double-approve blocked`);
}
