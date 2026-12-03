# TheMealDB endpoints and search

**Sources**
- API page: https://www.themealdb.com/api.php
- API guide: https://www.themealdb.com/documentation
- AI agent guide: https://www.themealdb.com/AGENTS.md
- OpenAPI V1 spec: https://www.themealdb.com/api/spec/openapi-v1.yaml

Read on 2026-12-03. **(observed)** = we called the API with test key `1` and saw this.

## Base URLs

| Version | Base | Notes |
|---|---|---|
| V1 (free + supporter) | `https://www.themealdb.com/api/json/v1/{KEY}/` | `{KEY}` is `1` for development |
| V2 (premium, beta) | `https://www.themealdb.com/api/json/v2/{KEY}/` | Needs the supporter key |

The key is part of the **URL path**, not a header. Anyone who sees the URL sees the key, so in FoodAI every call goes through our Netlify Function (`/api/meals/*`) and the key lives in `MEALDB_API_KEY`.

## Endpoints

| Purpose | Endpoint | Returns | Tier |
|---|---|---|---|
| Search meal by name | `search.php?s=Arrabiata` | full meal records | Free |
| List meals by first letter | `search.php?f=a` | full meal records | Free |
| Look up a meal by ID | `lookup.php?i=52772` | one full meal record | Free |
| One random meal | `random.php` | one full meal record | Free |
| Ten random meals | `randomselection.php` | full records | **Premium** |
| Latest meals | `latest.php` | full records | **Premium** |
| All categories (with image + description) | `categories.php` | `categories[]`: `idCategory`, `strCategory`, `strCategoryThumb`, `strCategoryDescription` | Free |
| Category / area / ingredient names | `list.php?c=list`, `list.php?a=list`, `list.php?i=list` | `meals[]` of names (ingredients also have `idIngredient`, `strDescription`, `strType`, `strThumb`) | Free |
| Filter by one main ingredient | `filter.php?i=chicken_breast` | `meals[]` **summaries** | Free |
| Filter by several ingredients | `filter.php?i=chicken_breast,garlic,salt` on **V2** | summaries | **Premium** |
| Filter by category | `filter.php?c=Seafood` | summaries | Free |
| Filter by area (cuisine) | `filter.php?a=Canadian` | summaries | Free |

### Summaries vs full records

`filter.php` returns summaries only: `idMeal`, `strMeal`, `strMealThumb`, and (observed) `strArea`, `strCountry`. AGENTS.md: *"Filter responses contain summaries; lookup responses contain the full ingredients, measures, and instructions."* To show ingredients or have/missing badges you must call `lookup.php?i={idMeal}` for each result.

### Search details

- Ingredient names in `filter.php?i=` use **underscores for spaces** (`chicken_breast`) per the API page examples. URL-encode user input anyway.
- Multi-ingredient on V1 returns `{"meals":null}` (observed: `filter.php?i=chicken_breast,garlic`), so on the free tier filter by one ingredient and score the rest ourselves.
- ⚠️ Name search: the guide says *"Search meals by their full name"*; the OpenAPI spec says `s` is a *"Full or partial meal name"*. Test both; don't promise partial matching in copy.
- ⚠️ The site says premium lets you *"list the full database rather than limited to 100 items"*, but does not say which free endpoints are capped. Treat every free list as possibly truncated.

### Recorded example (observed): `filter.php?i=salmon`

8 summaries: 52959, 53079, 52773, 52960, 53234, 53248, 52823, 52882. See `../examples/fixtures/filter-ingredient-salmon.json`.

## AGENTS.md workflow rules to follow

- Always look up a meal before presenting its ingredients or instructions.
- Never imply that an ingredient-filter result proves the user has everything needed.
- Never invent measures; if a measure is blank, show the ingredient without one.
