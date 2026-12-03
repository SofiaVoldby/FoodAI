---
name: recipe-matching
description: "FoodAI's own ingredient matching: normalisation, synonyms, have/missing scoring and ranking on top of TheMealDB. Use when changing search results, pantry logic or ingredient badges."
---
# Recipe matching (our logic, not TheMealDB's)

TheMealDB only answers "meals containing ingredient X". Scoring against the user's pantry is ours (docs/01 §1.5–1.6).

## Flow
1. Filter by the main ingredient: v1 single; v2 multi when `MEALDB_TIER=premium`.
2. Look up the first N results (12, then "Load more") with concurrency 4, and cache them.
3. Score each recipe against the pantry chips. Sort by fewest missing, then by the highest share the user has.

## Normalise (pure, unit-tested)
lowercase → trim → collapse spaces → `_`→space → strip punctuation (keep inner hyphens) → naive singular ("breasts"→"breast", "tomatoes"→"tomato", "leaves"→"leaf").

## Match
- Exact normalised match, **or** a whole-word prefix/suffix ("chicken" ⊂ "chicken breast"), **or** a synonym table ("cornstarch"≈"corn flour", "minced garlic"≈"garlic").
- Fuzzy matches are labelled **"probably have"**.
- An optional "assume staples" toggle (salt, pepper, water, oil) is off by default.

## Never
- Never compare or convert measures. They are display-only free text.
- Never claim a filter result means the user has everything (AGENTS.md).
- Never claim allergen, diet or medical suitability.
