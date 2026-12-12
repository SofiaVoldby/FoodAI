// Local TheMealDB built from fixtures recorded with the free test key "1" (tests/fixtures/mealdb/).
// Unknown ids/ingredients answer {"meals":null}, like the real API. Failure modes can be switched on.
import http from 'node:http';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const DIR = new URL('../fixtures/mealdb/', import.meta.url);
const load = (f) => JSON.parse(readFileSync(new URL(f, DIR), 'utf8'));

export async function startMockMealDB({ port = 0 } = {}) {
  const lookups = new Map(readdirSync(new URL('lookup/', DIR)).map((f) => [f.replace('.json', ''), load(`lookup/${f}`)]));
  const calls = [];
  let mode = 'ok'; // ok | 500 | 429 | slow | html
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    calls.push(url.pathname + url.search);
    const m = /^\/api\/json\/v[12]\/([^/]+)\/([a-z]+\.php)$/.exec(url.pathname);
    const send = (obj, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(typeof obj === 'string' ? obj : JSON.stringify(obj)); };
    if (!m) return send({ error: 'nope' }, 404);
    if (mode === '500') return send('oops', 500);
    if (mode === '429') return send('slow down', 429, { 'retry-after': '30' });
    if (mode === 'html') return send('<html>maintenance</html>', 200, { 'content-type': 'text/html' });
    if (mode === 'slow') return setTimeout(() => send({ meals: null }), 9500);
    const [, , file] = m;
    const q = Object.fromEntries(url.searchParams);
    if (file === 'lookup.php') return send(lookups.get(q.i) ?? { meals: null });
    if (file === 'filter.php' && q.i) { const f = `filter-i-${q.i.toLowerCase()}.json`; return send(existsSync(new URL(f, DIR)) ? load(f) : { meals: null }); }
    if (file === 'filter.php' && q.c) { const f = `filter-c-${q.c}.json`; return send(existsSync(new URL(f, DIR)) ? load(f) : { meals: null }); }
    if (file === 'search.php' && q.s !== undefined) {
      const term = q.s.toLowerCase();
      const meals = [...lookups.values()].map((b) => b.meals?.[0]).filter((x) => x && x.strMeal.toLowerCase().includes(term));
      return send({ meals: meals.length ? meals : null });
    }
    if (file === 'categories.php') return send(load('categories.json'));
    if (file === 'list.php' && q.i === 'list') return send(load('list-i.json'));
    if (file === 'random.php') return send(lookups.get('52772'));
    return send({ meals: null });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`, calls,
    setMode(m) { mode = m; },
    close: () => new Promise((r) => server.close(r)),
  };
}
