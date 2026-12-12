// E2E harness: starts the local mocks (Supabase Auth/PostgREST, TheMealDB, GitHub, Anthropic), rebuilds the
// generated files so the CSP pins the MOCK Supabase origin, then runs the real site with `netlify dev`
// (static files + the real Netlify Functions + local Blobs) and drives it with real Chromium.
// Only fake values are used. Nothing here talks to a real service.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startMockSupabase } from '../helpers/mock-supabase.mjs';
import { startMockMealDB } from '../helpers/mock-mealdb.mjs';
import { startMockGitHub } from '../helpers/mock-github.mjs';
import { startMockAnthropic } from '../helpers/mock-anthropic.mjs';
import { FAKE_SECRETS } from '../helpers/env.mjs';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const PORT = Number(process.env.E2E_PORT || 8888);
export const BASE = `http://localhost:${PORT}`;
export const PASSWORD = 'correct horse battery';

/** Chromium: honour PLAYWRIGHT_BROWSERS_PATH / CHROMIUM_PATH, else the preinstalled binary, else Playwright's default. */
function chromiumPath() {
  for (const p of [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium']) if (p && existsSync(p)) return p;
  return undefined;
}

/** netlify CLI: NETLIFY_BIN, else node_modules/.bin/netlify, else `npx --yes netlify-cli`. */
function netlifyCommand() {
  if (process.env.NETLIFY_BIN) return [process.env.NETLIFY_BIN, []];
  const local = `${ROOT}node_modules/.bin/netlify`;
  if (existsSync(local)) return [local, []];
  return ['npx', ['--yes', 'netlify-cli']];
}

async function waitFor(url, ms = 90_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${url}`);
}

/** Seed files for the mock GitHub repo (what the agent can read and change). */
const REPO_FILES = {
  'README.md': '# FoodAI\n',
  'public/js/home.js': "// home\nexport const greeting = 'What can I cook?';\n",
  'docs/notes.md': '# Notes\n\nOld line.\n',
};

export async function startStack() {
  const supabase = await startMockSupabase();
  const mealdb = await startMockMealDB();
  const github = await startMockGitHub({ files: REPO_FILES, token: FAKE_SECRETS.GITHUB_TOKEN });
  const anthropic = await startMockAnthropic();

  const env = {
    ...process.env,
    SUPABASE_URL: supabase.url,
    SUPABASE_PUBLISHABLE_KEY: supabase.publishableKey,
    MEALDB_BASE_URL: mealdb.url,
    MEALDB_API_KEY: FAKE_SECRETS.MEALDB_API_KEY,
    ANTHROPIC_API_KEY: FAKE_SECRETS.ANTHROPIC_API_KEY,
    ANTHROPIC_BASE_URL: anthropic.baseURL,
    GITHUB_TOKEN: FAKE_SECRETS.GITHUB_TOKEN,
    GITHUB_API_URL: github.url,
    JOB_INVOKE_SECRET: FAKE_SECRETS.JOB_INVOKE_SECRET,
    CONSOLE_ALLOW_DEV: '1',
    NETLIFY_TELEMETRY_DISABLED: '1',
    BROWSER: 'none',
    // Function workers refuse --use-openssl-ca in NODE_OPTIONS (some sandboxes set it); NODE_EXTRA_CA_CERTS still applies.
    NODE_OPTIONS: (process.env.NODE_OPTIONS || '').replace('--use-openssl-ca', '').trim(),
    // Optional: a directory holding a `deno` binary (netlify dev's edge runtime) when dl.deno.land is unreachable.
    PATH: process.env.DENO_BIN_DIR ? `${process.env.DENO_BIN_DIR}:${process.env.PATH}` : process.env.PATH,
  };
  // Pin the CSP to the mock Supabase origin (public/_headers is generated, gitignored).
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: ROOT, env, stdio: 'pipe' });

  const [cmd, pre] = netlifyCommand();
  const logs = [];
  const dev = spawn(cmd, [...pre, 'dev', '--offline', '--port', String(PORT), '--no-open'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  dev.stdout.on('data', (d) => logs.push(String(d)));
  dev.stderr.on('data', (d) => logs.push(String(d)));
  try {
    await waitFor(`${BASE}/manifest.webmanifest`);
    await waitFor(`${BASE}/api/config`);
  } catch (e) {
    try { process.kill(-dev.pid, 'SIGTERM'); } catch { /* gone */ }
    throw new Error(`${e.message}\n--- netlify dev output ---\n${logs.join('').slice(-4000)}`);
  }

  const browser = await chromium.launch({ executablePath: chromiumPath() });

  async function stop() {
    await browser.close().catch(() => {});
    try { process.kill(-dev.pid, 'SIGTERM'); } catch { /* gone */ }
    await Promise.all([supabase.close(), mealdb.close(), github.close(), anthropic.close()]);
    // Restore the generated files to the plain (no SUPABASE_URL) build.
    const clean = { ...process.env }; delete clean.SUPABASE_URL;
    execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: ROOT, env: clean, stdio: 'pipe' });
  }
  return { supabase, mealdb, github, anthropic, browser, logs, stop };
}

/** iPhone 13-sized context, with console errors and CSP violations collected. */
export async function phoneContext(browser, opts = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    serviceWorkers: 'allow', ...opts,
  });
  context.problems = [];
  context.on('page', (p) => watch(p, context.problems));
  return context;
}
export async function desktopContext(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  context.problems = [];
  context.on('page', (p) => watch(p, context.problems));
  return context;
}
function watch(page, problems) {
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
}

/** Sign in through the real login page (email + password against the mock Supabase Auth). */
export async function signIn(page, email, next = '/') {
  await page.goto(`${BASE}/auth/?next=${encodeURIComponent(next)}`);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#submit-btn').click();
  await page.waitForURL((u) => u.pathname === new URL(next, BASE).pathname, { timeout: 15_000 });
  await ready(page);
}

/** The app shell sets <html data-auth> once the session and role are known; page modules are wired by then. */
export async function ready(page) {
  await page.waitForFunction(() => !!document.documentElement.dataset.auth && document.documentElement.dataset.auth !== 'unknown', null, { timeout: 15_000 });
}
