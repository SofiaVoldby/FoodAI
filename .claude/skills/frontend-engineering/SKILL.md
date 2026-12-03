---
name: frontend-engineering
description: "Building FoodAI's front end: semantic HTML, CSS, vanilla JS modules, search/autocomplete, pantry chips, results, recipe page and console screens. Use when implementing or reviewing UI code in public/."
---
# Front-end engineering

- Plain HTML/CSS/ES modules in `public/`. Pages: `index.html` (search, pantry, categories), `recipe.html`, `console.html`.
- Data only from same-origin `/api/*`. Render with `textContent`/DOM APIs, never `innerHTML` with data.
- Components:
  - **ingredient combobox:** ARIA combobox pattern, options from `/api/meals/list?type=i`;
  - **pantry chips:** `localStorage`, each with a "Remove X" button;
  - **results grid:** one link per card;
  - **recipe:** `<ul>` ingredients with Have/Missing text badges, `<ol>` steps;
  - **diff table** for the console.
- States for every view: idle, loading (`aria-busy`, skeleton `aria-hidden`), results, empty (with suggestions), error (with Retry), offline.
- Debounce search input (300 ms). Cancel stale requests with `AbortController`.
- Use Sable's design tokens as CSS custom properties. Mobile-first layout, touch targets ≥ 44 px, `prefers-reduced-motion` and `prefers-color-scheme` respected.
- Performance: no framework, lazy-load images (`loading="lazy"`, `/small` thumbs on cards), minimal JS on first load.
- Show attribution to TheMealDB on recipe pages.
