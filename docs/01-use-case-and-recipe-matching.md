# 1. Use case and recipe matching

**What Can I Cook?** helps people find recipes using ingredients they already have. They can also search by meal name or browse by category. Recipe data comes from [TheMealDB](https://www.themealdb.com/).

This file explains what TheMealDB provides, what the free tier allows, and which matching logic **we must build ourselves**.

> Research date: 2026-12-03. Every claim below links to an official TheMealDB page. Where we called the API ourselves, the claim is marked **(observed)**. Those calls used the test key `1` through a fetch service, so we could not see the HTTP headers.

---

## 1.1 Sources

| Source | URL |
|---|---|
| API page (endpoints, test key, premium) | https://www.themealdb.com/api.php |
| API guide (authentication, free vs premium) | https://www.themealdb.com/documentation |
| AI agent guide (fields, workflow, attribution) | https://www.themealdb.com/AGENTS.md |
| OpenAPI V1 spec | https://www.themealdb.com/api/spec/openapi-v1.yaml |
| Terms of use (last updated 01/07/2025) | https://www.themealdb.com/terms_of_use.php |
| Directory where the project found the API | https://mcp-api.netlify.app/ ("Vibe Coding API Directory") |

The directory gives general advice that applies here: *"Put API keys in a `.env` file or a server function (Netlify Functions …), never in front-end code or a public GitHub repo."* We could not find a TheMealDB entry in the first page of the directory listing, so the TheMealDB pages above are our source of truth.

---

## 1.2 Access tier and API key: what we can legally ship

| Question | What the docs say | Source |
|---|---|---|
| Can we use the free key `1`? | *"You can use the test API key "1" during development of your app or for educational use."* | api.php |
| Can we release publicly with `1`? | *"However you must become a supporter if releasing publicly on an appstore."* The API guide adds: *"If you are shipping an app publicly, you should become a supporter to get a production API key."* AGENTS.md says: *"Publicly released applications and production services should obtain the appropriate production or Premium access."* | api.php, documentation, AGENTS.md |
| What does it cost? | A one-off "£10 lifetime upgrade". The terms say: *"We now simply offer a single lifetime subscription. Its a one off payment so no cancellation is required."* | documentation, terms |
| What does premium add? | Beta V2 API, multi-ingredient filter, `randomselection.php`, `latest.php`, adding your own meals, and *"list the full database rather than limited to 100 items."* | api.php |
| Attribution | Paid use: *"must mention us as the source of the data."* AGENTS.md suggests: `Recipe data and imagery: TheMealDB (https://www.themealdb.com/)` | terms, AGENTS.md |
| Other rules | Use the official endpoints and don't scrape the website. Don't resell the API. Keep copyright and trademark notices. *"You may use our API to develop apps and services as long as you stay within the rate limit."* | terms |

### Decision

* **Development and preview deploys:** use test key `1`.
* **Public production launch:** buy the supporter key (£10, one-off) **before** the Netlify site is promoted publicly. A public PWA on Netlify is a "publicly released application", even though it is not in an app store.
* **Where the key lives:** in the Netlify environment variable `MEALDB_API_KEY`. The browser never sees it, because the key is part of the URL path (`/api/json/v1/{key}/…`). All recipe calls therefore go through a Netlify Function. See [03-netlify-architecture.md](03-netlify-architecture.md).

### ⚠️ Unclear in the docs

1. **The rate limit is never stated.** The terms mention *"the rate limit"* but no page gives a number. Plan for defensive caching and handle `429` or other non-200 responses.
2. **The "100 items" cap is not tied to specific endpoints.** We don't know which free endpoints are truncated (for example `list.php?i=list` or `filter.php?c=…`). Treat every list as possibly incomplete.
3. **"App store" vs "publicly".** The wording on api.php is narrower ("appstore") than the API guide and AGENTS.md ("publicly"). We follow the stricter reading.
4. **CORS headers are not documented.** AGENTS.md calls the API *"browser-friendly"*, but no page documents `Access-Control-Allow-Origin`. Our design proxies every call through a function, so this does not block us. If anyone later wants direct browser calls, verify the headers first.
5. **Partial name search.** The API guide says *"Search meals by their full name"*. The OpenAPI spec says `s` is a *"Full or partial meal name"*. Test both against real data.

---

## 1.3 Feature → endpoint → response fields

Base URL: `https://www.themealdb.com/api/json/v1/{KEY}/`. Premium V2 uses `…/api/json/v2/{KEY}/`.

| App feature | Endpoint | Key response fields | Tier |
|---|---|---|---|
| Find recipes by one ingredient | `filter.php?i=chicken_breast` | `meals[]` summaries: `idMeal`, `strMeal`, `strMealThumb`, plus `strArea` and `strCountry` (observed) | Free |
| Find recipes containing **several** ingredients | `v2/{KEY}/filter.php?i=chicken_breast,garlic,salt` | same summaries | **Premium only** |
| Search by meal name | `search.php?s=Arrabiata` | full `Meal` records (see 1.4) | Free |
| Browse A–Z | `search.php?f=a` | full `Meal` records | Free |
| Recipe detail page | `lookup.php?i=52772` | full `Meal` record | Free |
| Category list (with images and descriptions) | `categories.php` | `categories[]`: `idCategory`, `strCategory`, `strCategoryThumb`, `strCategoryDescription` | Free |
| Category names only | `list.php?c=list` | `meals[]` of `{strCategory}` | Free |
| Browse a category | `filter.php?c=Seafood` | `meals[]` summaries | Free |
| Browse by cuisine (optional) | `list.php?a=list`, `filter.php?a=Canadian` | summaries | Free |
| Ingredient autocomplete | `list.php?i=list` | `meals[]`: `idIngredient`, `strIngredient`, `strDescription`, `strThumb`, `strType` | Free (may be capped, see 1.2) |
| "Surprise me" | `random.php` | one full `Meal` | Free |
| Meal images | `{strMealThumb}/small` (200×200), `/medium` (350×350), `/large` (500×500) | — | Free |
| Ingredient images | `https://www.themealdb.com/images/ingredients/{Name}.png` (+ `/small`, `/medium`, `/large`; the API page also shows `-small.png` variants) | — | Free |
| Link back to the source | `https://www.themealdb.com/meal/{idMeal}` | — | — |

**Important (from AGENTS.md):** *"Filter responses contain summaries; lookup responses contain the full ingredients, measures, and instructions."* To show have/missing ingredients for filter results, the app **must call `lookup.php` for each result** it wants to score.

---

## 1.4 Meal record shape (observed: `lookup.php?i=52772`)

```jsonc
{
  "meals": [{
    "idMeal": "52772",
    "strMeal": "Teriyaki Chicken Casserole",
    "strMealAlternate": null,
    "strCategory": "Chicken",
    "strArea": "Japanese",
    "strCountry": "Japan",                     // observed; listed in OpenAPI MealSummary
    "strInstructions": "Preheat oven to 350° F. ...\r\nCombine soy sauce, ...",
    "strMealThumb": "https://www.themealdb.com/images/media/meals/wvpsxx1468256321.jpg",
    "strTags": "Meat,Casserole",
    "strYoutube": "https://www.youtube.com/watch?v=4aZr5hZXP_s",
    "strIngredient1": "soy sauce",  "strMeasure1": "3/4 cup",
    "strIngredient7": "chicken breasts", "strMeasure7": "2",
    "strIngredient10": "",  "strMeasure10": "",      // empty string
    "strIngredient16": null, "strMeasure16": null,   // null
    "strSource": null, "strImageSource": null,
    "strCreativeCommonsConfirmed": null, "dateModified": null
  }]
}
```

Rules from AGENTS.md for building the ingredient list: *"pair `strIngredientN` with `strMeasureN` for the same value of `N`, keep the original order, trim whitespace, and ignore null or empty ingredient slots. A measure can be blank even when its ingredient exists."*

Empty slots can be either `""` or `null` (observed). Instructions contain `\r\n` line breaks. Split on `/\r?\n/`, trim each line, and drop empty lines before rendering numbered steps.

---

## 1.5 Proposed MVP (works on the free tier and upgrades cleanly)

### User flow

1. **Home:** an ingredient input with autocomplete, a meal-name search field, and a category grid.
2. **"What can I cook with X?"** The user picks one *main* ingredient, then optionally adds more pantry items as chips stored in `localStorage`.
3. **Results:**
   * The app calls `filter.php?i={main}` and gets summaries. On premium, it calls `v2 filter.php?i={all chips}` instead.
   * It looks up the first *N* results (for example 12, then "Load more") to get the full ingredient lists.
   * It scores each recipe against the pantry chips. Sort order: fewest missing ingredients, then the highest share of ingredients the user already has.
   * Each card shows "You have 5 of 8 ingredients · missing: ginger, brown rice".
4. **Recipe detail:** image, category and area, ingredient list with ✓ (have) / ✗ (missing) badges, numbered steps, optional YouTube and source links, and TheMealDB attribution with a link to `/meal/{idMeal}`.
5. **Search by name:** `search.php?s=`. **Browse:** `categories.php`, then `filter.php?c=`.

### Why this fits the free tier

* The free tier filters by only **one** ingredient (observed: v1 `filter.php?i=chicken_breast,garlic` returns `{"meals":null}`). We use one ingredient as the server-side filter and do all multi-ingredient scoring ourselves.
* After the premium upgrade, the server-side filter narrows candidates by every ingredient. The same client-side scoring still produces the have/missing display. The only change is one switch: `MEALDB_TIER=premium`.

### Lookup volume

Scoring 12 results costs 1 filter call plus 12 lookup calls. To keep within the unstated rate limit:

* Cache `lookup.php` responses with `Cache-Control` headers set by the proxy function, and in the service worker. Meal records change rarely. The exact Netlify CDN caching headers were not researched here; check [Netlify caching](https://docs.netlify.com/build/caching/caching-overview/) before relying on edge caching of function responses.
* Cache `list.php` and `categories.php` for a long time (24 h).
* Run lookups with limited concurrency (4 at a time).

---

## 1.6 Have / missing ingredients: our matching logic (not TheMealDB's)

TheMealDB only answers *"which meals have ingredient X?"* It does **not** compare a recipe against a pantry. AGENTS.md warns: *"Never imply that an ingredient-filter response proves a user has everything needed; perform a full meal lookup first."*

### Normalisation (pure function, unit-tested)

```text
normalise(s):
  lowercase → trim → collapse whitespace → replace "_" with " "
  strip punctuation except internal hyphens
  naive singularise: "breasts"→"breast", "tomatoes"→"tomato", "leaves"→"leaf" (small rule list)
match(pantryItem, recipeIngredient):
  exact normalised match
  OR one is a whole-word suffix/prefix of the other ("chicken" ⊂ "chicken breast")
  OR synonym table (e.g. "cornstarch"≈"corn flour", "minced garlic"≈"garlic")
```

* **Pantry staples:** a toggle "Assume I have salt, pepper, water, oil" excludes those from the "missing" list. It is off by default and shown clearly.
* **Measures** are display-only. We never convert or compare quantities, because they are free text like `"1 (12 oz.)"`.
* **Labels:** the UI says "probably have" when the match was fuzzy (prefix or synonym) rather than exact, so users aren't misled.
* **Safety:** never claim a recipe is allergen-free or meets a diet. AGENTS.md: *"The database is a recipe resource, not an allergen certification service."*

### Who does what

| Concern | TheMealDB | Our app |
|---|---|---|
| Single-ingredient filter | ✅ | — |
| Multi-ingredient filter ("all of") | ✅ premium only | Client-side scoring on the free tier |
| Ranking by fewest missing | ❌ | ✅ |
| Have/missing badges | ❌ | ✅ (needs lookup per meal) |
| Spelling/synonym tolerance | ❌ (exact names; underscores for spaces) | ✅ normalise + synonym table + autocomplete from `list.php?i=list` |
| Name search | ✅ | Debounce, trim, encode |

---

## 1.7 Empty results, incomplete data and errors

### Empty results

* Normal "no data" response: `{"meals":null}` (observed for an unknown ingredient and for the multi-ingredient call on v1).
* According to the OpenAPI spec, `meals` may also be a **string** ("Legacy no-data or access-level message") or an **object** ("Legacy access-level message").
* **Rule:** treat anything that is not a non-empty array as "no results".
* **UI:** "No recipes found with *saffron*." Then offer suggestions: try a broader ingredient, check spelling (show the closest autocomplete matches), or browse categories.

### Incomplete recipe data

| Field state | Handling |
|---|---|
| Ingredient `""`/`null` | Skip the slot |
| Ingredient present, measure blank | Show the ingredient with no measure (don't invent "to taste") |
| `strInstructions` null or empty | Show "Instructions not available. See the original source" and link `strSource` or the TheMealDB page |
| `strMealThumb` null | Use a local placeholder SVG with `alt=""` (decorative), because the meal name is already in the heading |
| `strYoutube`/`strSource` null | Hide the links |
| `strTags` null | Hide the tag list |
| `idMeal` as string vs integer | The OpenAPI spec allows both. Always treat it as a string |

### API and network errors (handled in the proxy and mirrored in the UI)

| Failure | Proxy behaviour | UI message |
|---|---|---|
| Timeout (> 8 s) | Abort and return `504 {error:"upstream_timeout"}` | "TheMealDB is taking too long. Try again." + Retry button |
| Upstream non-200 / 5xx | Return `502 {error:"upstream_error"}` | "Recipe service is unavailable right now." |
| Upstream 429 | Return `503` with `Retry-After` if present | "Too many searches. Wait a moment." |
| Non-JSON body | Return `502` | as above |
| Our own rate limit | Netlify returns `429` | "You're searching very quickly. Please wait a minute." |
| Offline (browser) | — (service worker) | "You're offline. Showing saved recipes." |

Validate every response shape in the proxy (a hand-written guard or a Zod schema) before forwarding, so the client always receives `{ meals: Meal[] }` or a typed error.

---

## 1.8 Open questions for the team

> **Decided (D2, [decisions.md](decisions.md)):** TheMealDB is the only recipe data source. Don't add other external recipe APIs for now.


1. When do we buy the supporter key? (Recommended: before the production domain is shared.)
2. Should pantry chips sync across devices? (MVP: no. `localStorage` only, no accounts.)
3. How large should the synonym table be? Start with about 30 entries from common failed searches. Log anonymised "no results" terms in Netlify function logs to grow it.
