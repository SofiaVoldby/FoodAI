// Worked example 3: a test that fails if any secret value shows up in a response body, header or log.
// OWASP Secrets Management: detect leaks in logs/output. FoodAI rule: refer to secrets by name only.
// Run: node 03-secret-leak-scan.mjs   (uses fake values, never real secrets)
import assert from 'node:assert/strict';

const SECRET_NAMES = ['ANTHROPIC_API_KEY', 'GITHUB_TOKEN', 'MEALDB_API_KEY', 'SESSION_SECRET', 'CONSOLE_PASSWORD_HASH'];

/** Returns the names of secrets whose values (raw, base64 or URL-encoded) appear in the text. */
export function findLeaks(text, env) {
  return SECRET_NAMES.filter((name) => {
    const v = env[name];
    if (!v || v.length < 8) return false; // short values (e.g. MEALDB key "1") can't be scanned reliably
    return text.includes(v) || text.includes(Buffer.from(v).toString('base64')) || text.includes(encodeURIComponent(v));
  });
}

export async function scanResponse(res, env, logs = []) {
  const parts = [await res.clone().text(), ...[...res.headers].map(([k, v]) => `${k}: ${v}`), ...logs];
  return findLeaks(parts.join('\n'), env);
}

// ---- Proof ----
const env = {
  ANTHROPIC_API_KEY: 'sk-ant-FAKE-0123456789',
  GITHUB_TOKEN: 'github_pat_FAKE_abcdefghij',
  MEALDB_API_KEY: '1',
  SESSION_SECRET: 'fake-session-secret-xyz',
};

// A bad handler that forwards an upstream URL containing a key into its error body.
const leaky = new Response(JSON.stringify({ error: 'fetch failed: https://api.example/v1/sk-ant-FAKE-0123456789' }));
assert.deepEqual(await scanResponse(leaky, env), ['ANTHROPIC_API_KEY']);

// A bad log line with an Authorization header.
assert.deepEqual(await scanResponse(new Response('{}'), env, ['GET /git/ref auth=Bearer github_pat_FAKE_abcdefghij']), ['GITHUB_TOKEN']);

// Base64-encoded leaks are caught too.
assert.deepEqual(findLeaks(Buffer.from('fake-session-secret-xyz').toString('base64'), env), ['SESSION_SECRET']);

// The good handler returns a generic code.
assert.deepEqual(await scanResponse(Response.json({ error: 'upstream_error' }), env, ['meals_upstream_failed status=502']), []);
console.log('OK leak scan flags raw, base64 and log leaks; generic errors pass');
