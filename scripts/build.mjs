// Netlify build command (netlify.toml [build].command). Never runs tests or agent-editable code
// (docs/06 open items 1 and 2: the Free plan has no env scopes, so the build can see secrets).
// It only reads .claude/agents, .claude/skills, knowledge/ and SUPABASE_URL, and writes generated files.
import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';

const run = (script) => execFileSync(process.execPath, [new URL(script, import.meta.url).pathname], { stdio: 'inherit' });
run('./check-env.mjs'); // fails a production build with a clear message if the Supabase settings are unusable
run('./build-agents-manifest.mjs');
run('./build-headers.mjs');
copyFileSync(new URL('../netlify/functions/_lib/matching.mjs', import.meta.url), new URL('../public/js/matching.js', import.meta.url));
console.log('matching: copied netlify/functions/_lib/matching.mjs -> public/js/matching.js');
