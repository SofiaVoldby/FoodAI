# Worked example 1: plan for "pantry chips with have/missing badges"

Goal from the human lead: *"Let people add pantry ingredients as chips and see which ingredients they have or are missing on each result and recipe."*

## Wave 0 — contract (sequential, unblocks everyone)
| Task | Agent | Output |
|---|---|---|
| T1 Define `score()` input/output and the `/api/meals/lookup` response the UI relies on | software-architect | Contract note in `docs/`, ADR if a decision changes |

## Wave 1 — parallel (independent once T1 exists)
| Task | Agent | Depends on |
|---|---|---|
| T2 Implement `normalise`/`match`/`score` + unit tests with fixtures | mealdb-api-expert | T1 |
| T3 Chip interaction + badge states + copy (incl. "probably have", staples toggle) | Wren | T1 |
| T4 Chip and badge visuals, tokens, contrast | Sable | T1 |

*Launched in one message with three Agent calls.*

## Wave 2 — build (after T2–T4)
| Task | Agent | Depends on |
|---|---|---|
| T5 Chips UI, badges on cards and recipe page | frontend-engineer | T2, T3, T4 |

## Wave 3 — review (parallel)
| Task | Agent | Depends on |
|---|---|---|
| T6 Review T5 against flow and copy | Wren | T5 |
| T7 Review T5 visuals | Sable | T5 |
| T8 Review T2 (pure functions, no network) | security-expert — only if T2 touched a function; otherwise skip | T2 |

## Wave 4 — QA gate
| Task | Agent | Depends on |
|---|---|---|
| T9 E2E (chips persist, badges, keyboard), axe on states, unit suite green | qa-engineer | T6, T7 |

**Done when** T9 reports `STATUS: done` with tests listed, and the human lead commits. No agent commits.

### Why this is a good plan
- Contract first prevents three specialists guessing the same interface differently.
- Waves 1 and 3 are truly independent → parallel. Wave 2 waits for designs, so it's sequential.
- Each change has its review pair; QA is last; the human commits.
