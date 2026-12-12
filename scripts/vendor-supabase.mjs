// Vendors the pinned @supabase/supabase-js into public/vendor/supabase-js/ as ONE self-hosted ES module.
// Why: CSP `script-src 'self'` (no CDN at runtime) and the package ships no single-file browser build
// (dist/umd is empty in 2.120.0). Human-run (docs/06 item 0.11 fallback): `npm run vendor:supabase`, then
// review and commit. public/vendor/** is on the Agent Console deny list (D7), so agents can't change it.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const pkg = JSON.parse(readFileSync('node_modules/@supabase/supabase-js/package.json', 'utf8'));
const pinned = JSON.parse(readFileSync('package.json', 'utf8')).dependencies['@supabase/supabase-js'];
if (pkg.version !== pinned) throw new Error(`installed supabase-js ${pkg.version} != pinned ${pinned}`);

mkdirSync('public/vendor/supabase-js', { recursive: true });
const outfile = 'public/vendor/supabase-js/supabase.mjs';
await build({
  stdin: { contents: "export { createClient } from '@supabase/supabase-js';", resolveDir: process.cwd(), loader: 'js' },
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'inline',
  outfile, logLevel: 'warning',
});
const sha = createHash('sha256').update(readFileSync(outfile)).digest('hex');
writeFileSync('public/vendor/supabase-js/VERSION.json', JSON.stringify({ package: '@supabase/supabase-js', version: pkg.version, file: 'supabase.mjs', sha256: sha }, null, 2) + '\n');
console.log(`vendored @supabase/supabase-js ${pkg.version} -> ${outfile} (sha256 ${sha.slice(0, 12)}…)`);
