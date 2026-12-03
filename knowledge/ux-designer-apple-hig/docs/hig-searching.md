# Apple HIG: Searching

**Source:** https://developer.apple.com/design/human-interface-guidelines/searching (read 2026-12-03; page last changed June 8, 2026). Bold lines are verbatim headings from the page.

- **"If search is important, give it a primary position in your app or view."** In apps with tab bars, search is often a dedicated tab.
- **"Aim to make your app's content searchable through a single location."**
- **"Clearly display the current scope of a search."** Use descriptive placeholder text, a scope bar or a title.
- **"Provide suggestions to make searching easier."** Show recent searches before typing and predictive suggestions while typing.
- **"Take privacy into consideration before displaying search history."** If you show history, give people a way to clear it.

## FoodAI application

| HIG point | FoodAI decision |
|---|---|
| Primary position | The ingredient field is the first thing on Home, in the top glass bar; visible without scrolling on a 375-pt-wide phone |
| Single location | One search field with a scope control: **Ingredient** (default) · **Meal name**. Category browse is a separate grid below, not a third search box |
| Show scope | Placeholder changes with scope: "Ingredient, e.g. chicken" / "Meal name, e.g. lasagne"; results heading repeats it: "Recipes with chicken" |
| Suggestions | Ingredient autocomplete from TheMealDB's ingredient list; recent searches (max 5) when the field is focused and empty |
| Privacy | Recent searches stay on the device (`localStorage`), with a "Clear" button in the recent list |
