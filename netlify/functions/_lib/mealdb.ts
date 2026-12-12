// TheMealDB proxy core (owner: mealdb-api-expert). Allow-listed routes only (no open relay), key from env only,
// typed errors, validated + whitelisted response fields. Sources: https://www.themealdb.com/api.php ,
// https://www.themealdb.com/AGENTS.md , docs/01 §1.7, knowledge/mealdb-api-expert/docs/*.
import {
  MAX_FILTER_INGREDIENTS, MAX_LOOKUPS, cleanPantry, rank, rankCandidates, scoreMeal,
} from './matching.mjs';

export type Env = Record<string, string | undefined>;
export class UpstreamError extends Error {
  constructor(public status: number, public code: string, public retryAfter?: string | null) { super(code); }
}

const TEXT_RE = /^[\p{L}\p{N} '’&(),.\-]{1,60}$/u;
const UPSTREAM_TIMEOUT_MS = 8000;
const LOOKUP_CONCURRENCY = 4;

/** Base URL. MEALDB_BASE_URL (tests/mocks) is honoured ONLY in the local `dev` context. */
export function baseUrl(env: Env, deployContext: string | undefined): string {
  const tier = env.MEALDB_TIER === 'premium' ? 'v2' : 'v1';
  const key = deployContext === 'production' || deployContext === 'dev' ? (env.MEALDB_API_KEY || '1') : '1';
  const root = deployContext === 'dev' && env.MEALDB_BASE_URL ? env.MEALDB_BASE_URL.replace(/\/+$/, '') : 'https://www.themealdb.com';
  return `${root}/api/json/${tier}/${encodeURIComponent(key)}/`;
}

export async function upstream(base: string, file: string, params: Record<string, string>, fetchImpl: typeof fetch = fetch): Promise<any> {
  const url = new URL(file, base);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { accept: 'application/json' } });
  } catch (err) {
    const name = (err as Error)?.name;
    throw new UpstreamError(name === 'TimeoutError' || name === 'AbortError' ? 504 : 502, name === 'TimeoutError' || name === 'AbortError' ? 'upstream_timeout' : 'upstream_error');
  }
  if (res.status === 429) throw new UpstreamError(503, 'upstream_rate_limited', res.headers.get('retry-after'));
  if (!res.ok) throw new UpstreamError(502, 'upstream_error');
  try {
    return await res.json();
  } catch {
    throw new UpstreamError(502, 'upstream_error'); // non-JSON body
  }
}

const httpsOnly = (v: unknown) => (typeof v === 'string' && /^https:\/\/[^\s]+$/.test(v) ? v : null);
const webLink = (v: unknown) => (typeof v === 'string' && /^https?:\/\/[^\s]+$/.test(v) ? v : null);
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : v == null ? null : String(v).slice(0, max));
const thumb = (v: unknown) => (typeof v === 'string' && /^https:\/\/www\.themealdb\.com\/images\/[^\s]+$/.test(v) ? v : null);

/** Keep only the fields the app uses. Anything else from upstream is dropped. */
export function cleanMeal(m: any) {
  if (!m || typeof m !== 'object' || !/^\d{1,8}$/.test(String(m.idMeal ?? ''))) return null;
  const out: Record<string, string | null> = {
    idMeal: String(m.idMeal),
    strMeal: str(m.strMeal),
    strCategory: str(m.strCategory, 60),
    strArea: str(m.strArea, 60),
    strInstructions: str(m.strInstructions, 20_000),
    strMealThumb: thumb(m.strMealThumb),
    strTags: str(m.strTags, 200),
    strYoutube: httpsOnly(m.strYoutube),
    strSource: webLink(m.strSource),
  };
  for (let n = 1; n <= 20; n++) {
    out[`strIngredient${n}`] = str(m[`strIngredient${n}`], 80);
    out[`strMeasure${n}`] = str(m[`strMeasure${n}`], 80);
  }
  return out;
}

export function cleanSummary(m: any) {
  if (!m || typeof m !== 'object' || !/^\d{1,8}$/.test(String(m.idMeal ?? ''))) return null;
  return { idMeal: String(m.idMeal), strMeal: str(m.strMeal), strMealThumb: thumb(m.strMealThumb) };
}

const arrayOf = (body: any, key: string) => (Array.isArray(body?.[key]) ? body[key] : []); // null / legacy string / object → []

/** Map a filter value to TheMealDB's form ("chicken breast" → "chicken_breast"). */
export const toFilterValue = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '_');

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = { status: 'fulfilled', value: await fn(items[i]) }; } catch (reason) { out[i] = { status: 'rejected', reason }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export type Route = { cache: string; run: (q: URLSearchParams, base: string, env: Env, f: typeof fetch) => Promise<unknown> };
const bad = () => { throw new UpstreamError(400, 'bad_request'); };
const only = (q: URLSearchParams, allowed: string[]) => {
  const keys = [...q.keys()];
  if (keys.some((k) => !allowed.includes(k)) || new Set(keys).size !== keys.length) bad();
};

export const ROUTES: Record<string, Route> = {
  search: {
    cache: 'private, max-age=3600',
    async run(q, base, _env, f) {
      only(q, ['s', 'f']);
      const s = q.get('s');
      const fl = q.get('f');
      if ((s === null) === (fl === null)) bad();
      if (s !== null && !TEXT_RE.test(s.trim())) bad();
      if (fl !== null && !/^[a-z]$/i.test(fl)) bad();
      const body = await upstream(base, 'search.php', s !== null ? { s: s.trim() } : { f: fl as string }, f);
      return { meals: arrayOf(body, 'meals').map(cleanMeal).filter(Boolean) };
    },
  },
  filter: {
    cache: 'private, max-age=3600',
    async run(q, base, env, f) {
      only(q, ['i', 'c', 'a']);
      const entries = [...q.entries()];
      if (entries.length !== 1) bad();
      const [k, v] = entries[0];
      const parts = k === 'i' ? v.split(',').map((p) => p.trim()).filter(Boolean) : [v.trim()];
      if (!parts.length || parts.some((p) => !TEXT_RE.test(p))) bad();
      if (parts.length > 1 && env.MEALDB_TIER !== 'premium') bad(); // free tier: one ingredient per filter call
      const body = await upstream(base, 'filter.php', { [k]: k === 'i' ? parts.map(toFilterValue).join(',') : parts[0] }, f);
      return { meals: arrayOf(body, 'meals').map(cleanSummary).filter(Boolean) };
    },
  },
  lookup: {
    cache: 'private, max-age=86400',
    async run(q, base, _env, f) {
      only(q, ['i']);
      const i = q.get('i') ?? '';
      if (!/^\d{1,8}$/.test(i)) bad();
      const body = await upstream(base, 'lookup.php', { i }, f);
      return { meals: arrayOf(body, 'meals').map(cleanMeal).filter(Boolean).slice(0, 1) };
    },
  },
  categories: {
    cache: 'private, max-age=86400',
    async run(q, base, _env, f) {
      only(q, []);
      const body = await upstream(base, 'categories.php', {}, f);
      return {
        categories: arrayOf(body, 'categories')
          .filter((c: any) => c && typeof c.strCategory === 'string')
          .map((c: any) => ({ idCategory: str(c.idCategory, 10), strCategory: str(c.strCategory, 60), strCategoryThumb: thumb(c.strCategoryThumb), strCategoryDescription: str(c.strCategoryDescription, 600) })),
      };
    },
  },
  list: {
    cache: 'private, max-age=86400',
    async run(q, base, _env, f) {
      only(q, ['type']);
      const type = q.get('type');
      if (!type || !['c', 'a', 'i'].includes(type)) bad();
      const body = await upstream(base, 'list.php', { [type as string]: 'list' }, f);
      const field = type === 'c' ? 'strCategory' : type === 'a' ? 'strArea' : 'strIngredient';
      return { items: arrayOf(body, 'meals').map((m: any) => str(m?.[field], 80)).filter(Boolean) };
    },
  },
  random: {
    cache: 'no-store',
    async run(q, base, _env, f) {
      only(q, []);
      const body = await upstream(base, 'random.php', {}, f);
      return { meals: arrayOf(body, 'meals').map(cleanMeal).filter(Boolean).slice(0, 1) };
    },
  },
  /**
   * GET /api/meals/match?i=chicken,garlic,soy sauce[&staples=1]
   * Free tier: filter.php per pantry ingredient (first 5), union the meal ids (meals found for more of your
   * ingredients first), look up the top 12 (concurrency 4, 8 s timeout each), score every recipe against the
   * whole pantry, rank. Premium tier: one v2 multi-ingredient filter call instead of five.
   */
  match: {
    cache: 'private, max-age=600',
    async run(q, base, env, f) {
      only(q, ['i', 'staples']);
      const raw = (q.get('i') ?? '').split(',');
      if (raw.length > 40) bad();
      const pantry = cleanPantry(raw);
      if (!pantry.length || pantry.some((p) => !TEXT_RE.test(p))) bad();
      const staples = q.get('staples');
      if (staples !== null && staples !== '0' && staples !== '1') bad();
      const assumeStaples = staples === '1';
      const searched = pantry.slice(0, MAX_FILTER_INGREDIENTS);

      let hits: [string, unknown[]][];
      let failures = 0;
      let firstError: UpstreamError | null = null;
      if (env.MEALDB_TIER === 'premium') {
        const body = await upstream(base, 'filter.php', { i: searched.map(toFilterValue).join(',') }, f);
        hits = [[searched.join(', '), arrayOf(body, 'meals')]];
      } else {
        const settled = await mapLimit(searched, LOOKUP_CONCURRENCY, (ing) => upstream(base, 'filter.php', { i: toFilterValue(ing) }, f));
        hits = [];
        settled.forEach((s, idx) => {
          if (s.status === 'fulfilled') hits.push([searched[idx], arrayOf(s.value, 'meals')]);
          else { failures++; firstError ??= s.reason instanceof UpstreamError ? s.reason : new UpstreamError(502, 'upstream_error'); }
        });
        if (failures === searched.length) throw firstError ?? new UpstreamError(502, 'upstream_error');
      }

      const candidates = rankCandidates(hits, MAX_LOOKUPS);
      const looked = await mapLimit(candidates, LOOKUP_CONCURRENCY, (c) => upstream(base, 'lookup.php', { i: c.id }, f));
      const scored = [];
      let lookupFailures = 0;
      looked.forEach((s, idx) => {
        const meal = s.status === 'fulfilled' ? cleanMeal(arrayOf(s.value, 'meals')[0]) : null;
        if (!meal) { lookupFailures++; return; }
        const r = scoreMeal(meal, pantry, { assumeStaples });
        scored.push({ ...r, foundWith: candidates[idx].matched });
      });
      if (candidates.length && !scored.length) throw firstError ?? new UpstreamError(502, 'upstream_error');
      const total = new Set(hits.flatMap(([, list]) => (list as any[]).map((m) => String(m?.idMeal)))).size;
      return {
        results: rank(scored),
        meta: {
          pantry, searched, assumeStaples,
          tier: env.MEALDB_TIER === 'premium' ? 'premium' : 'free',
          candidates: total, scored: scored.length,
          partial: failures > 0 || lookupFailures > 0,
        },
      };
    },
  },
};
