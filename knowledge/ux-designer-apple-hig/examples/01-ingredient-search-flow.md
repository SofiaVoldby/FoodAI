# Worked example 1: "What can I cook with chicken?" flow

Grounded in: HIG Searching (primary position, scope, suggestions, privacy), HIG Loading, HIG Buttons (44 pt), `docs/01` §1.5 MVP, AGENTS.md rule "look up before presenting ingredients".

## Goal
A person with chicken in the fridge finds a recipe they can make, with as few missing ingredients as possible, in under 30 seconds on an iPhone.

## Steps

| # | Screen / state | What the person sees | What they do | System |
|---|---|---|---|---|
| 1 | Home, field focused, empty | Glass top bar with search field, scope "Ingredient · Meal name", placeholder "Ingredient, e.g. chicken". Under it: Recent (max 5, with **Clear**) | Types "chi" | — |
| 2 | Suggestions | List: Chicken, Chicken Breast, Chicken Stock, Chickpeas… (≤ 8, 44-pt rows). Status: "4 suggestions" after typing pauses | Taps **Chicken** | Adds chip "Chicken", runs search |
| 3 | Loading | Heading "Recipes with chicken". 6 skeleton cards after 300 ms; status "Searching…" | Can still add pantry chips | `filter?i=chicken`, then look up the first 12 |
| 4 | Results | Cards: photo, name, "You have 3 of 9 · Missing: ginger, cornstarch…" sorted by fewest missing. Status "12 recipes found" | Adds chips "soy sauce", "garlic" | Re-scores **without** a new search; order updates; status "Updated for 3 ingredients" |
| 5 | Recipe | Large photo, name (focus moves to it), category/area, **Ingredients** with "Have"/"Missing" text badges, numbered **Method**, links, attribution "Recipe data and imagery: TheMealDB" | Taps ⭐ **Save** | Saved for offline; toast "Saved for offline" (status, no alert) |
| 6 | Back | Results exactly where they were (scroll + chips kept) | — | — |

## Decisions and why

- **One field, scoped** (HIG: single location, show scope) instead of three search boxes.
- **"Probably have"** label when the match is fuzzy (e.g. "chicken" vs "chicken breasts") so we don't over-promise.
- **Staples toggle** ("Assume I have salt, pepper, water, oil") is off by default and visible above results.
- **No alerts** anywhere in this flow (HIG: alerts are for critical, actionable situations).
- **Thumb reach:** primary actions in the top bar and the bottom area; the Save star is in the recipe's sticky bottom bar.

## Edge cases → see `02-state-copy.json`
Empty results, TheMealDB down, rate-limited, offline, recipe with no instructions, recipe with no photo.
