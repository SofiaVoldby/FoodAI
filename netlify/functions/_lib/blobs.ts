// Netlify Blobs access (owner: netlify-engineer). Strong consistency for everything that drives a decision.
// Tests inject an in-memory store with the same contract (getWithMetadata / setJSON with onlyIfMatch|onlyIfNew).
import { getStore } from '@netlify/blobs';

export interface JsonStore {
  get(key: string, opts: { type: 'json' }): Promise<any>;
  getWithMetadata(key: string, opts: { type: 'json' }): Promise<{ data: any; etag?: string } | null>;
  setJSON(key: string, value: unknown, opts?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean; etag?: string } | void>;
}
export const STORES = { jobs: 'agent-jobs', proposals: 'proposals', usage: 'usage' } as const;
type StoreName = (typeof STORES)[keyof typeof STORES];

let factory: (name: StoreName) => JsonStore = (name) => getStore({ name, consistency: 'strong' }) as unknown as JsonStore;
export const store = (name: StoreName) => factory(name);
export function setStoreFactory(f: (name: StoreName) => JsonStore) { factory = f; }

/** In-memory store used by unit tests (same conditional-write semantics as Blobs). */
export function memoryStore(): JsonStore & { dump(): Map<string, unknown> } {
  const m = new Map<string, { data: string; etag: string }>();
  let n = 0;
  return {
    async get(key) { const v = m.get(key); return v ? JSON.parse(v.data) : null; },
    async getWithMetadata(key) { const v = m.get(key); return v ? { data: JSON.parse(v.data), etag: v.etag } : null; },
    async setJSON(key, value, opts = {}) {
      const cur = m.get(key);
      if (opts.onlyIfNew && cur) return { modified: false };
      if (opts.onlyIfMatch && cur?.etag !== opts.onlyIfMatch) return { modified: false };
      const etag = `"e${++n}"`;
      m.set(key, { data: JSON.stringify(value), etag });
      return { modified: true, etag };
    },
    dump() { return new Map([...m].map(([k, v]) => [k, JSON.parse(v.data)])); },
  };
}

/** Compare-and-swap update. fn returns the new value, or null to abort. Returns the written value or null. */
export async function casUpdate<T>(s: JsonStore, key: string, fn: (cur: T | null) => T | null, tries = 10): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    const cur = await s.getWithMetadata(key, { type: 'json' });
    const next = fn((cur?.data as T) ?? null);
    if (next === null) return null;
    const res = cur?.etag ? await s.setJSON(key, next, { onlyIfMatch: cur.etag }) : await s.setJSON(key, next, { onlyIfNew: true });
    if (!res || res.modified !== false) return next;
    await new Promise((r) => setTimeout(r, Math.random() * 15 * (i + 1)));
  }
  throw new Error('blob contention');
}
