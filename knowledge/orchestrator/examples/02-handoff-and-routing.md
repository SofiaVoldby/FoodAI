# Worked example 2: a handoff and how to route it

## The specialist's handoff (frontend-engineer, T5)

```
STATUS: needs-review
SUMMARY: Added pantry chips (localStorage) and Have/Missing badges on result cards and the recipe page, using score() from public/js/matching.js.
FILES: public/js/pantry.js, public/js/results.js, public/js/recipe.js, public/css/chips.css
TESTS: npx vitest run tests/unit/matching.test.js — 15 passed. Manual keyboard pass on Chrome desktop.
RISKS / OPEN QUESTIONS: ⚠️ Chip remove button is 36 px tall on small screens. ⚠️ Not yet checked with VoiceOver.
NEXT: Wren to review flow and copy; Sable to review chip sizing and contrast; qa-engineer after reviews.
```

## What the orchestrator does with it

1. **Check claims against rules, not just trust them.** "36 px" breaks the 44-pt target rule → route to Sable *with that line quoted* and ask for a fix spec, then back to frontend-engineer.
2. **Launch the reviews in parallel** (one message, two Agent calls). Each prompt is self-contained because subagents start fresh:

> **To Wren:** Review the pantry-chip flow and copy in `public/js/pantry.js`, `results.js`, `recipe.js` against `knowledge/ux-designer-apple-hig/examples/01-ingredient-search-flow.md` and `02-state-copy.json`. Decisions D1–D6 apply. Focus: "probably have" wording, staples toggle discoverability, empty pantry state. Return the standard handoff block; list each issue with file and line.

> **To Sable:** Review `public/css/chips.css` against `knowledge/ui-designer-apple-liquid-glass/` tokens and the 44×44 pt rule. Known issue: remove button is 36 px on small screens — give the exact CSS fix. Run `node knowledge/ui-designer-apple-liquid-glass/examples/01-contrast-check.mjs` if tokens changed. Return the handoff block.

3. **Hold QA** until both reviews are `done` and fixes are in. Then send qa-engineer the file list, the review outcomes and the open ⚠️ (VoiceOver) to cover manually.
4. **Never** pass on "approved" from a subagent as human approval; the human lead commits.
