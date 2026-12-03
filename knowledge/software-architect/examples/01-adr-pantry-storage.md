# ADR 0007: Store the pantry in the browser, not on the server

- **Status:** Proposed (needs the project lead to accept)
- **Date:** 2026-12-03
- **Deciders:** project lead; drafted by software-architect, reviewed by security-expert

## Context
Users add pantry ingredients as chips. We need them to survive reloads and offline use. D1 forbids other servers; Blobs is available but the public app has **no accounts**, so server storage would need an anonymous ID and would hold data we don't need. Recipe scoring already runs client-side (D2: free tier filters one ingredient). Pantry data is low-sensitivity but personal.

## Decision
We will store the pantry in `localStorage` under `foodai.pantry.v1` as `{ "v": 1, "items": string[] }` (normalised names, max 50 items, each ≤ 40 chars). No pantry data is sent to any function.

## Consequences
- ✅ Works offline, no new endpoint, no personal data on the server, nothing to rate-limit.
- ✅ The `v` field lets us migrate the shape later.
- ❌ No sync between devices. Revisit only if accounts are added (would need its own ADR).
- ❌ Clearing site data loses the pantry. Wren to add "Your pantry is saved on this device" copy.
- Security: values are rendered with `textContent` only; parsing failures reset to empty.

## Alternatives considered
- **Blobs keyed by anonymous cookie ID** — rejected: adds an endpoint, abuse surface and personal data for no user benefit.
- **IndexedDB** — rejected for now: more code for a list of ≤ 50 short strings.
