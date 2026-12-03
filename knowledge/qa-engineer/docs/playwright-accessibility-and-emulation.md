# Playwright: accessibility testing and device emulation

**Sources**
- Accessibility testing: https://playwright.dev/docs/accessibility-testing
- Emulation: https://playwright.dev/docs/emulation
- Locators: https://playwright.dev/docs/locators
- Auto-retrying assertions: https://playwright.dev/docs/test-assertions

## axe-core

Install: `npm install @axe-core/playwright` (dev dependency).

```js
import AxeBuilder from '@axe-core/playwright';
const results = await new AxeBuilder({ page })
  .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])   // FoodAI also adds 'wcag22aa'
  .include('#results')                  // optional: scan part of the page
  .exclude('#element-with-known-issue') // optional
  .disableRules(['duplicate-id'])       // only with a written reason
  .analyze();
expect(results.violations).toEqual([]);
```

- Scan **every state** (empty, loading, results, error, offline, dialog open), not just first load.
- Playwright's docs: automated tests catch some common problems, but *many accessibility problems can only be discovered through manual testing* — keyboard and screen-reader passes stay in the release checklist.

## Emulation

```js
// playwright.config: projects
{ name: 'iPhone', use: { ...devices['iPhone 13'] } },
{ name: 'Pixel',  use: { ...devices['Pixel 5'] } },
```

- Device descriptors set viewport, `userAgent`, `deviceScaleFactor`, `isMobile`, `hasTouch`.
- Other options: `colorScheme: 'dark'`, `reducedMotion: 'reduce'`, `locale`, `timezoneId`, `offline`, `geolocation` + `permissions`.
- Emulation is not a real device: Chromium with an iPhone UA is not Safari. Install, Add to Home Screen, and iOS storage eviction must be checked on real phones.

## Locators and assertions

- Prefer user-facing locators: `getByRole('button', { name: 'Search' })`, `getByLabel('Ingredient')`, `getByText(...)`. They double as a light accessibility check (an unlabeled control can't be found by role + name).
- `@playwright/test` assertions auto-retry (`await expect(locator).toHaveText(...)`). With the plain library API, use `locator.waitFor()` / `page.waitForFunction()` before asserting.
