# Recipe record: ingredients, measures, instructions, images

**Sources**
- AI agent guide (field rules): https://www.themealdb.com/AGENTS.md
- OpenAPI V1 spec (`Meal` schema): https://www.themealdb.com/api/spec/openapi-v1.yaml
- API page (image sizes): https://www.themealdb.com/api.php
- Recorded response: `../examples/fixtures/lookup-52772.json` (observed 2026-12-03)

## Fields in a full meal record

| Field | Meaning | Notes |
|---|---|---|
| `idMeal` | ID | String in practice; OpenAPI allows string or integer. Always treat as a string |
| `strMeal` | Name | |
| `strMealAlternate` | Alternate name | Often `null` |
| `strCategory`, `strArea`, `strCountry` | Category, cuisine, country | `strCountry` observed, listed in OpenAPI |
| `strInstructions` | Cooking instructions | Free text with `\r\n` line breaks (observed) |
| `strMealThumb` | Image URL | |
| `strTags` | Comma-separated tags | Often `null` |
| `strYoutube`, `strSource` | Video and source links | Can be `null` or `""` |
| `strIngredient1` … `strIngredient20` | Ingredients | Empty slots are `""` **or** `null` (both observed) |
| `strMeasure1` … `strMeasure20` | Measures | Free text, e.g. `"3/4 cup"`, `"1 (12 oz.)"`; can be blank even when the ingredient exists |
| `strImageSource`, `strCreativeCommonsConfirmed`, `dateModified` | Metadata | Usually `null` |

## Ingredient measurements: the pairing rule

AGENTS.md: *"pair `strIngredientN` with `strMeasureN` for the same value of `N`, keep the original order, trim whitespace, and ignore null or empty ingredient slots. A measure can be blank even when its ingredient exists."*

So:
1. Loop N = 1..20.
2. Read and trim `strIngredientN`; skip if `null`/empty.
3. Read and trim `strMeasureN`; keep `""` as "no measure" — never fill in "to taste".
4. Keep the original order.

Measures are **display only**. Don't parse or convert them; they are not structured.

## Cooking instructions

- Split on `/\r?\n/`, trim each line, drop empty lines, then render as an ordered list (`<ol>`).
- Some recipes prefix lines with "STEP 1" etc.; don't add a second number on top — strip a leading `/^step\s*\d+[:.)]?\s*/i` if you render your own numbers. (Our own rule, not from the docs.)
- If `strInstructions` is empty, show "Instructions not available" and link `strSource` or `https://www.themealdb.com/meal/{idMeal}`.

## Meal images

Append a size to `strMealThumb` (API page):

| Suffix | Size |
|---|---|
| `/small` | 200×200 |
| `/medium` | 350×350 |
| `/large` | 500×500 |

Use `srcset` with these three for cards and the recipe hero. The meal name is in the heading, so a card image can be decorative (`alt=""`); on the recipe page use `alt="{strMeal}"` if the image is the only visual of the dish.

## Ingredient images

`https://www.themealdb.com/images/ingredients/{Ingredient Name}.png`, with `/small`, `/medium`, `/large` variants (the API page also shows `-small.png`-style names). The name is the ingredient name with spaces, URL-encoded.

## Linking back

`https://www.themealdb.com/meal/{idMeal}` is the public page for a meal. Show it next to the attribution.
