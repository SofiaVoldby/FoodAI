// Cost controls (docs/04 §4.5.6): global daily caps and a per-user 10-minute window, race-safe with Blobs CAS.
// userId is the verified token `sub`, never a request value.
import { casUpdate, store, STORES } from './blobs.ts';

const intEnv = (v: string | undefined, d: number) => (v && /^\d{1,6}$/.test(v) ? Number(v) : d);

export async function takeBudget(kind: 'jobs' | 'chats', userId: string, env: Record<string, string | undefined> = process.env, now = Date.now()) {
  const s = store(STORES.usage);
  const day = new Date(now).toISOString().slice(0, 10);
  const dailyLimit = kind === 'jobs' ? intEnv(env.AGENT_DAILY_JOB_LIMIT, 30) : intEnv(env.AGENT_DAILY_CHAT_LIMIT, 300);
  const userLimit = kind === 'jobs' ? 3 : 20;
  const windowKey = `user/${userId}/w/${Math.floor(now / 600_000)}`;
  const bump = (limit: number) => (cur: Record<string, number> | null) => {
    const c = { jobs: 0, chats: 0, ...(cur ?? {}) };
    if (c[kind] >= limit) return null;
    c[kind] += 1;
    return c;
  };
  if (!(await casUpdate(s, windowKey, bump(userLimit)))) return { ok: false as const, reason: 'user_limit' };
  if (!(await casUpdate(s, `day/${day}`, bump(dailyLimit)))) return { ok: false as const, reason: 'daily_limit' };
  return { ok: true as const };
}
