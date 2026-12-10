#!/usr/bin/env bash
# Runs every runnable worked example in knowledge/. Needs Node 22.18+ (runs .mts by type stripping),
# Python 3.11+ with PyYAML, and these npm packages resolvable from here:
#   npm i --no-save diff @anthropic-ai/sdk playwright @axe-core/playwright vitest @supabase/supabase-js
# and PostgreSQL server binaries + psql for the RLS test (apt-get install -y postgresql).
# No real keys or network: every example uses fixtures, local mocks or a local server.
set -euo pipefail
cd "$(dirname "$0")"
REPO="${REPO_ROOT:-$(cd .. && pwd)}"
run() { echo "▶ $*"; "$@"; }
run node mealdb-api-expert/examples/01-parse-meal-record.mjs
run node mealdb-api-expert/examples/02-proxy-url-builder.mjs
run node mealdb-api-expert/examples/03-have-missing-ranking.mjs
run node pwa-mobile-expert/examples/01-validate-manifest.mjs
run node pwa-mobile-expert/examples/02-offline.spec.mjs
run node agent-console-engineer/examples/01-chat-stream.mjs
run node agent-console-engineer/examples/02-proposal-tool-loop.mjs
run node agent-console-engineer/examples/03-approve-commit.mjs
run node security-expert/examples/01-role-escalation-checklist.mjs
run node security-expert/examples/02-csrf-origin-guard.mjs
run node security-expert/examples/03-secret-leak-scan.mjs
run python3 netlify-engineer/examples/01-check-netlify-toml.py
run node netlify-engineer/examples/02-meals-function.mts
run node netlify-engineer/examples/03-blobs-daily-cap.mts
run npx vitest run qa-engineer/examples/01-normalise.test.mjs
run node qa-engineer/examples/02-search.e2e.mjs
run node qa-engineer/examples/03-axe.e2e.mjs
run node frontend-engineer/examples/01-combobox.e2e.mjs
run node frontend-engineer/examples/02-latest-only-fetch.mjs
run node frontend-engineer/examples/03-recipe-render.e2e.mjs
run node ui-designer-apple-liquid-glass/examples/01-contrast-check.mjs
run node ui-designer-apple-liquid-glass/examples/02-glass-fallbacks.e2e.mjs
run node ux-designer-apple-hig/examples/02-check-copy.mjs
run node software-architect/examples/02-contract-check.mjs
run node orchestrator/examples/03-check-plan.mjs
run bash supabase-auth-engineer/examples/01-check-rls.sh
run node supabase-auth-engineer/examples/02-require-role.mjs
run node supabase-auth-engineer/examples/03-auth-client-flows.mjs
run python3 meta-agent/examples/01-lint-team.py "$REPO"
echo "ALL EXAMPLES PASSED"
