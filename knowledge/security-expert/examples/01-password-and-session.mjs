// Worked example 1: console login check and signed session cookie.
// OWASP Password Storage: scrypt N=2^17, r=8, p=1; compare in constant time.
// OWASP Session Management: >=64 bits entropy, Secure/HttpOnly/SameSite, renew on login, absolute timeout.
// Run: node 01-password-and-session.mjs
import { scrypt as scryptCb, randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';

const scrypt = promisify(scryptCb);
const PARAMS = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

/** Offline helper for the human lead: produces the CONSOLE_PASSWORD_HASH value. */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize('NFKC'), salt, 32, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const [alg, N, r, p, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt' || typeof password !== 'string' || password.length > 256) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length,
    { N: Number(N), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem });
  return timingSafeEqual(actual, expected);
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data, secret) => createHmac('sha256', secret).update(data).digest('base64url');

export function issueSession(secret, now = Date.now()) {
  const payload = { sid: b64url(randomBytes(16)), iat: now, exp: now + 8 * 3600 * 1000 }; // 128-bit sid, 8 h absolute
  const data = b64url(JSON.stringify(payload));
  return {
    payload,
    cookie: `__Host-fc_session=${data}.${sign(data, secret)}; Path=/; Max-Age=28800; HttpOnly; Secure; SameSite=Strict`,
  };
}

export function readSession(cookieHeader, secret, now = Date.now()) {
  const m = /(?:^|;\s*)__Host-fc_session=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)/.exec(cookieHeader ?? '');
  if (!m) return null;
  const [, data, mac] = m;
  const expected = Buffer.from(sign(data, secret));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const payload = JSON.parse(Buffer.from(data, 'base64url').toString());
  return payload.exp > now ? payload : null;
}

// ---- Proof ----
const stored = await hashPassword('correct horse battery staple');
assert.match(stored, /^scrypt\$131072\$8\$1\$/);
assert.equal(await verifyPassword('correct horse battery staple', stored), true);
assert.equal(await verifyPassword('Correct horse battery staple', stored), false);
assert.equal(await verifyPassword('x'.repeat(10_000), stored), false, 'oversized input refused before hashing');

const secret = randomBytes(32);
const a = issueSession(secret);
const b = issueSession(secret);
assert.notEqual(a.payload.sid, b.payload.sid, 'fresh sid on every login');
assert.match(a.cookie, /^__Host-.*; Path=\/; .*HttpOnly; Secure; SameSite=Strict$/);
assert.doesNotMatch(a.cookie, /Domain=/i, '__Host- cookies must not set Domain');
const header = a.cookie.split(';')[0];
assert.equal(readSession(header, secret).sid, a.payload.sid);

const [name, value] = header.split('=');
const mac = value.split('.')[1];
const forged = Buffer.from(JSON.stringify({ ...a.payload, exp: Date.now() + 1e12 })).toString('base64url');
assert.equal(readSession(`${name}=${forged}.${mac}`, secret), null, 'edited payload rejected');
assert.equal(readSession(header, randomBytes(32)), null, 'rotating SESSION_SECRET logs everyone out');
assert.equal(readSession(header, secret, a.payload.exp + 1), null, 'expired after 8 h');
assert.equal(readSession('fc_session=' + value, secret), null, 'unprefixed cookie ignored');
console.log('OK scrypt verify, signed __Host- cookie, tamper/rotation/expiry rejected');
