---
name: themealdb-api
description: "TheMealDB API facts for FoodAI: endpoints, response fields, null/legacy responses, free vs premium key rules, images and attribution. Use when calling, proxying, parsing or displaying TheMealDB data."
---
# TheMealDB API

Sources: https://www.themealdb.com/api.php · /documentation · /AGENTS.md · /terms_of_use.php (docs/01)

- D2: **TheMealDB is the only recipe source.**
- Base: `https://www.themealdb.com/api/json/v1/{KEY}/`. Premium V2: `/api/json/v2/{KEY}/`. The key is in the **path**, so all calls go through `/api/meals/*`.
- Key `1` is for development only. A public launch needs the £10 supporter key. Premium adds multi-ingredient filter, `randomselection`, `latest`, and full lists (free lists may be capped at 100).

| Use | Endpoint |
|---|---|
| By ingredient | `filter.php?i=chicken_breast` (summaries) |
| Multi-ingredient | `v2 filter.php?i=a,b,c` (**premium**; v1 returns `{"meals":null}`) |
| Name search | `search.php?s=` · by letter `search.php?f=a` |
| Detail | `lookup.php?i=52772` (full record) |
| Categories | `categories.php`, `list.php?c=list`, `filter.php?c=Seafood` |
| Areas / ingredients | `list.php?a=list`, `filter.php?a=`, `list.php?i=list` |
| Random | `random.php` |

- Summaries have `idMeal`, `strMeal`, `strMealThumb` (+ `strArea`, `strCountry`). **Only lookup gives ingredients and instructions.**
- Full record: `strIngredient1..20` paired with `strMeasure1..20`. Empty slots are `""` or `null`. A measure can be blank. Instructions use `\r\n`. `idMeal` may be string or int.
- "No data" = `{"meals":null}`. Legacy responses may put a string or object in `meals`, so treat anything that isn't a non-empty array as empty.
- Images: `{strMealThumb}/small|medium|large` (200/350/500 px); ingredients `/images/ingredients/{Name}.png`.
- Attribution on recipe pages: "Recipe data and imagery: TheMealDB". Link `https://www.themealdb.com/meal/{idMeal}`.
- Unknown: rate limit and CORS headers. Cache responses and handle 429/5xx.
