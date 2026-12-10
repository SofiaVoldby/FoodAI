# Knowledge: software-architect

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/platform-constraints.md](docs/platform-constraints.md) | Hard limits the design must fit: Netlify function modes and limits, Blobs consistency and CAS, headers, Free plan, TheMealDB tiers, Supabase Auth keys/tokens/limits — with sources |
| [docs/api-contracts.md](docs/api-contracts.md) | FoodAI's HTTP contracts (`/api/config`, `/api/meals/*`, bearer-token auth, access matrix, agents, jobs, proposals), error shape, job and proposal state machines |
| [docs/decision-records.md](docs/decision-records.md) | How to write and change decisions (ADR practice) and the D1–D11 baseline |
| [examples/01-adr-pantry-storage.md](examples/01-adr-pantry-storage.md) | A good decision record |
| [examples/contracts/](examples/contracts/) | JSON Schemas for a meal summary, a full meal, a job and a proposal |
| [examples/02-contract-check.mjs](examples/02-contract-check.mjs) | Validates real TheMealDB fixtures and sample Blobs records against the schemas, and checks the job/proposal state machines and the D9 access matrix |

Run: `node knowledge/software-architect/examples/02-contract-check.mjs` (no deps).
