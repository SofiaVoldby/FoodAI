# Decision records

**Sources:** Michael Nygard, "Documenting Architecture Decisions" (2011): https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions · ADR community site: https://adr.github.io/ (paraphrased).

## Practice (paraphrase of the sources)
- Record each **architecturally significant** decision in a short document: *Title, Status, Context, Decision, Consequences*.
- Write context neutrally (the forces at play), the decision in active voice ("We will…"), and consequences including the bad ones.
- Records are **immutable once accepted**: to change one, write a new record that supersedes it and mark the old one *Superseded by …*.
- Keep them in the repo next to the code, numbered, short (one or two pages).

## FoodAI conventions
- Short decisions live as rows in `docs/decisions.md` (D1–D11, plus proposed P-rows). Longer ones get an ADR file in `docs/adr/NNNN-title.md` and a row linking to it.
- Only the **project lead** accepts a decision. Agents write records with `Status: Proposed`.
- Baseline (don't contradict without a new record): D1 static + Functions + Blobs, no other servers · D2 TheMealDB only · D3 Approve commits straight to `main` · D4 Netlify Free (2 rate-limit rules, no env scopes) · D5 fine-grained PAT, Contents R/W, this repo only · D6 `personality:` frontmatter.
- Each record cites the official source for external facts and marks unknowns ⚠️.
