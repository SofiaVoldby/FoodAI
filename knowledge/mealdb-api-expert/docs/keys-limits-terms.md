# API key, limits and terms

**Sources**
- API page: https://www.themealdb.com/api.php
- API guide: https://www.themealdb.com/documentation
- AI agent guide: https://www.themealdb.com/AGENTS.md
- Terms of use (last updated 01/07/2025): https://www.themealdb.com/terms_of_use.php
- Project decision D2: `docs/decisions.md` (TheMealDB is the only recipe source)

## API key requirements

| Question | Answer (quote) | Source |
|---|---|---|
| Free key | *"You can use the test API key "1" during development of your app or for educational use."* | api.php |
| Public release | *"However you must become a supporter if releasing publicly on an appstore."* and *"If you are shipping an app publicly, you should become a supporter to get a production API key."* | api.php, documentation |
| Production | *"Publicly released applications and production services should obtain the appropriate production or Premium access."* | AGENTS.md |
| Price | £10 one-off lifetime: *"We now simply offer a single lifetime subscription. Its a one off payment so no cancellation is required."* | documentation, terms |
| App stores | *"You cannot publish apps to an appstore unless you are a paid subscriber."* | terms |

FoodAI rule: key `1` for local and Deploy Previews; the supporter key in `MEALDB_API_KEY` before the production site is shared publicly. Switch tiers with `MEALDB_TIER=free|premium`.

## Premium adds

V2 API, multi-ingredient filter, `randomselection.php`, `latest.php`, adding your own meals, and full lists *"rather than limited to 100 items"* (api.php).

## Limitations (⚠️ = not documented)

- ⚠️ **Rate limit:** the terms say you may use the API *"as long as you stay within the rate limit"* but no page gives a number. Cache aggressively, cap concurrency (4 lookups at a time), and handle 429/5xx.
- ⚠️ **100-item cap:** which free endpoints are capped is not stated.
- ⚠️ **CORS:** AGENTS.md calls the API "browser-friendly" but no page documents `Access-Control-Allow-Origin`. Irrelevant for us because we proxy.
- **One ingredient per filter** on the free tier (observed).
- **Not an allergen source:** AGENTS.md: *"The database is a recipe resource, not an allergen certification service."* Never claim a recipe is allergen-free or fits a diet.

## Terms that affect the app

- Attribution: paid use *"must mention us as the source of the data"*. Suggested text (AGENTS.md): `Recipe data and imagery: TheMealDB (https://www.themealdb.com/)`.
- Use the official API; don't scrape the website; don't resell the API; keep copyright notices.
