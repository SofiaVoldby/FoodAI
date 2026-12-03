// Worked example 2: search-as-you-type that never shows stale results.
// MDN: AbortController aborts a fetch (AbortError); AbortSignal.timeout() (TimeoutError); AbortSignal.any().
// fetch resolves on HTTP errors, so check res.ok.
// Run: node 02-latest-only-fetch.mjs
import assert from 'node:assert/strict';

export function createSearch({ fetchImpl = fetch, onResults, onError, debounceMs = 250, timeoutMs = 8000 }) {
  let timer, controller;
  return function search(term) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      controller?.abort();                                   // the previous request is now stale
      controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);
      try {
        const res = await fetchImpl(`/api/meals/search?s=${encodeURIComponent(term)}`, { signal });
        if (!res.ok) throw Object.assign(new Error('http'), { status: res.status });
        const { meals } = await res.json();
        if (!signal.aborted) onResults(term, meals);
      } catch (err) {
        if (err.name === 'AbortError') return;               // superseded: not an error for the user
        onError(term, err.name === 'TimeoutError' ? 'timeout' : err.status === 429 ? 'rate_limited' : 'unavailable');
      }
    }, debounceMs);
  };
}

// ---- Proof with a fake fetch whose latency we control ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const calls = [];
const fakeFetch = (latency) => async (url, { signal }) => {
  const term = new URL(url, 'http://x').searchParams.get('s');
  calls.push(term);
  await new Promise((resolve, reject) => {
    const t = setTimeout(resolve, latency[term] ?? 10);
    signal.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true });
  });
  if (term === 'boom') return new Response('{}', { status: 502 });
  return Response.json({ meals: [{ strMeal: `${term} result` }] });
};

let shown = [], errors = [];
let search = createSearch({ fetchImpl: fakeFetch({ pie: 200, pizza: 20 }), onResults: (t, m) => shown.push(t), onError: (t, e) => errors.push([t, e]), debounceMs: 30 });
search('p'); search('pi'); search('pie');      // keystrokes inside the debounce window collapse to 'pie'
await sleep(60);                                   // 'pie' is in flight (200 ms latency)...
search('pizza');                                   // ...and gets aborted when 'pizza' starts
await sleep(150);
assert.deepEqual(calls, ['pie', 'pizza'], 'one request per pause in typing');
assert.deepEqual(shown, ['pizza'], 'only the latest term is rendered');
assert.deepEqual(errors, [], 'aborts are silent');

shown = []; errors = []; calls.length = 0;
search = createSearch({ fetchImpl: fakeFetch({ slow: 500 }), onResults: (t) => shown.push(t), onError: (t, e) => errors.push([t, e]), debounceMs: 0, timeoutMs: 50 });
search('slow'); await sleep(100);
search('boom'); await sleep(50);
assert.deepEqual(errors, [['slow', 'timeout'], ['boom', 'unavailable']]);
assert.deepEqual(shown, []);
console.log('OK debounce collapses keystrokes, stale request aborted, timeout and HTTP 502 reported, aborts silent');
