// Vitest global setup: generate the agents manifest the console functions import. No secrets involved.
import { execFileSync } from 'node:child_process';
export default function setup() {
  execFileSync(process.execPath, ['scripts/build-agents-manifest.mjs'], { stdio: 'inherit' });
}
