---
name: typescript-javascript
description: "TypeScript/JavaScript conventions for FoodAI functions (.mts) and the front end (ES modules, no framework). Use when writing or reviewing any JS/TS code in this repo."
---
# TypeScript / JavaScript conventions

- Functions: TypeScript `.mts`, default export `async (req: Request, context: Context) => Response`, with `export const config: Config`. Types come from `@netlify/functions`.
- Front end: plain ES modules in `public/js/`. No framework or bundler unless the architect approves.
- Use `strict` TS. No `any` at boundaries; validate external data (TheMealDB, request bodies, Claude tool input) with type guards or Zod.
- Use web platform APIs: `fetch`, `Request`/`Response`, `URL`, `crypto.randomUUID()`, `AbortSignal.timeout(ms)`.
- Never build HTML from untrusted strings. Use `textContent` / `createElement`. Never use `innerHTML` with data.
- Handle errors with typed codes (`{ error: "upstream_timeout" }`). Log details server-side and never send stack traces or env values to the client.
- Small pure functions with unit tests (Vitest). Name files by feature (`_lib/allowlist.ts`, `public/js/search.js`).
