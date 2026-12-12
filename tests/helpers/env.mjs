// Fake env for function tests. Never real values; secret-looking strings are obviously fake test strings.
export const FAKE_SECRETS = {
  ANTHROPIC_API_KEY: 'sk-ant-FAKE-test-only-0123456789',
  GITHUB_TOKEN: 'github_pat_FAKE_test_token_0000',
  JOB_INVOKE_SECRET: 'fake-job-invoke-secret-for-tests',
  MEALDB_API_KEY: 'fake-mealdb-supporter-key-9876',
};
export function setEnv(vars) {
  const keep = ['PATH', 'HOME', 'NODE_ENV', 'TMPDIR', 'VITEST', 'VITEST_POOL_ID', 'VITEST_WORKER_ID', 'TEST'];
  for (const k of Object.keys(process.env)) if (!keep.includes(k)) delete process.env[k];
  Object.assign(process.env, vars);
}
export const ctx = (params = {}, context = 'production') => ({ params, deploy: { context }, ip: '203.0.113.9' });
export const SITE = 'https://sof-foodai.netlify.app';
export const sameOrigin = { origin: SITE, 'sec-fetch-site': 'same-origin', 'x-requested-with': 'fetch', 'content-type': 'application/json' };
