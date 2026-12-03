// Worked example 2: CSRF guard for state-changing console requests.
// OWASP CSRF cheat sheet: Fetch Metadata (Sec-Fetch-Site), Origin verification, custom request header;
// SameSite=Strict cookie as defence in depth.
// Run: node 02-csrf-origin-guard.mjs
import assert from 'node:assert/strict';

export function csrfCheck(req, siteOrigin) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return null;
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return 'cross-site request'; // modern browsers send it
  const origin = req.headers.get('origin');
  if (origin !== siteOrigin) return 'bad origin'; // also catches a missing Origin on POST
  if (req.headers.get('x-requested-with') !== 'fetch') return 'missing custom header';
  return null;
}

export const guard = (handler, siteOrigin) => async (req, ctx) => {
  if (csrfCheck(req, siteOrigin)) return Response.json({ error: 'forbidden' }, { status: 403 }); // don't echo the reason
  return handler(req, ctx);
};

// ---- Proof ----
const SITE = 'https://foodai.netlify.app';
const req = (headers, method = 'POST') => new Request(`${SITE}/api/proposals/p1/approve`, { method, headers });
const ok = { origin: SITE, 'sec-fetch-site': 'same-origin', 'x-requested-with': 'fetch' };

assert.equal(csrfCheck(req(ok), SITE), null);
assert.equal(csrfCheck(req({ ...ok, 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }), SITE), 'cross-site request');
assert.equal(csrfCheck(req({ ...ok, 'sec-fetch-site': 'same-site' }), SITE), 'cross-site request',
  'another *.netlify.app site is same-site, not same-origin');
assert.equal(csrfCheck(req({ 'x-requested-with': 'fetch' }), SITE), 'bad origin', 'no Origin on a POST is refused');
assert.equal(csrfCheck(req({ origin: SITE }), SITE), 'missing custom header', 'plain HTML form posts lack the header');
assert.equal(csrfCheck(req({}, 'GET'), SITE), null, 'safe methods pass (they must not change state)');

const approve = guard(async () => Response.json({ status: 'committed' }), SITE);
assert.equal((await approve(req({ origin: 'https://evil.example' }))).status, 403);
assert.equal((await approve(req(ok))).status, 200);
console.log('OK CSRF guard: cross-site, same-site sibling, missing Origin and missing header all refused');
