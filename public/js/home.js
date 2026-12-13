// Home: "What can I cook?" (frontend-engineer; flow and copy by ux-designer-apple-hig; visuals by Sable).
// Ingredient search → GET /api/meals/match (server: one filter call per ingredient, ≤ 5; lookup top 12; score).
// Name search → /api/meals/search (scored here with the same matching module). Categories → /api/meals/filter?c=.
import { shell } from './app-shell.js';
import { authFetch, signInUrl, AuthRequiredError } from './auth/client.js';
import { el, icon, announce, focusHeading, plural } from './ui.js';
import { createCombobox } from './combobox.js';
import { getPantry, setPantry, addToPantry, removeFromPantry, getAssumeStaples, setAssumeStaples } from './pantry.js';
import { listSaved } from './saved.js';
import { scoreMeal, rank, summaryLine, MAX_FILTER_INGREDIENTS } from './matching.js';

const $ = (id) => document.getElementById(id);
const FALLBACK_INGREDIENTS = ['Chicken', 'Chicken Breast', 'Beef', 'Pork', 'Salmon', 'Prawns', 'Eggs', 'Rice', 'Pasta', 'Potatoes', 'Onion', 'Garlic', 'Tomatoes', 'Carrots', 'Spinach', 'Mushrooms', 'Cheese', 'Milk', 'Butter', 'Flour', 'Lemon', 'Ginger', 'Soy Sauce', 'Honey', 'Chickpeas', 'Coconut Milk', 'Bell Pepper', 'Broccoli', 'Avocado', 'Lime'];
let ingredientOptions = FALLBACK_INGREDIENTS;
let lastResults = null; // { kind, items, pantryAtSearch }
let inflight = null;
let state = { session: null };

const ERROR_COPY = {
  upstream_error: ['Recipes can\'t load right now', 'TheMealDB isn\'t responding. Your ingredients and saved recipes are still here.'],
  upstream_timeout: ['This is taking too long', 'TheMealDB is slow to respond.'],
  upstream_rate_limited: ['Too many searches', 'Wait a minute, then search again.'],
  rate_limited: ['You\'re searching very quickly', 'Please wait a minute, then try again.'],
  offline: ['You\'re offline', 'New searches need a connection. Saved recipes still work.'],
  forbidden: ['Your account can\'t search yet', 'Your profile isn\'t set up. Sign out and in again, or contact the site owner.'],
  auth_unavailable: ['Sign-in service unavailable', 'We can\'t check your account right now. Try again in a moment.'],
  bad_request: ['Check your ingredients', 'Use letters, numbers and spaces only.'],
};

async function api(path, signal) {
  let res;
  try {
    res = await authFetch(path, { signal, headers: { accept: 'application/json' } });
  } catch (err) {
    if (err instanceof AuthRequiredError || err?.name === 'AbortError') throw err;
    throw Object.assign(new Error('offline'), { code: navigator.onLine ? 'upstream_error' : 'offline' });
  }
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const code = res.status === 429 ? 'rate_limited' : body?.error === 'offline' ? 'offline' : body?.error ?? 'upstream_error';
    throw Object.assign(new Error(code), { code });
  }
  return body;
}

// ---------- Pantry ----------
function renderChips() {
  const pantry = getPantry();
  const list = $('chips');
  list.replaceChildren(...pantry.map((item, i) => el('li', {},
    el('span', { class: `chip${i < MAX_FILTER_INGREDIENTS ? ' is-searched' : ''}` },
      item,
      el('button', { type: 'button', 'aria-label': `Remove ${item}`, onclick: () => {
        removeFromPantry(item);
        renderChips();
        announce(`Removed ${item}.`);
        rescore();
        $('pantry-input').focus();
      } }, icon('close'))))));
  $('pantry-empty').hidden = pantry.length > 0;
  $('pantry-note').hidden = pantry.length <= MAX_FILTER_INGREDIENTS;
  $('find-btn').disabled = pantry.length === 0;
  $('clear-pantry').hidden = pantry.length === 0;
}

function addIngredient(value) {
  const v = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!v) return;
  if (!/^[\p{L}\p{N} '’&(),.\-]{1,40}$/u.test(v)) { announce('Use letters, numbers and spaces only.'); return; }
  const before = getPantry().length;
  const after = addToPantry(v);
  $('pantry-input').value = '';
  renderChips();
  announce(after.length > before ? `Added ${v}. ${plural(after.length, 'ingredient')}.` : `${v} is already in your list.`);
  rescore();
}

// ---------- Results ----------
function setBusy(busy) { $('results').setAttribute('aria-busy', String(busy)); }

function showSkeleton() {
  $('results-body').replaceChildren(el('ul', { class: 'cards', 'aria-hidden': 'true' },
    ...Array.from({ length: 6 }, () => el('li', {}, el('div', { class: 'skeleton skeleton-card' })))));
}

function stateBlock(title, message, actions = []) {
  return el('div', { class: 'state', role: actions.length ? undefined : undefined },
    el('h3', { class: 'state-title', text: title }), el('p', { text: message }),
    actions.length ? el('div', { class: 'actions' }, ...actions) : null);
}

function showError(code, retry) {
  const [title, message] = ERROR_COPY[code] ?? ERROR_COPY.upstream_error;
  const actions = [];
  if (code === 'offline') actions.push(el('button', { class: 'btn btn-outline', type: 'button', onclick: showSaved }, 'Show Saved'));
  if (retry && code !== 'bad_request') actions.push(el('button', { class: 'btn btn-primary', type: 'button', onclick: retry }, 'Try Again'));
  const block = stateBlock(title, message, actions);
  block.setAttribute('role', 'alert');
  $('results-body').replaceChildren(block);
  $('results-title').textContent = 'Recipes';
  $('results-count').textContent = '';
}

function scoreRing(score) {
  const ring = el('div', { class: 'score', role: 'img', 'aria-label': `${score} percent match` },
    el('span', {}, `${score}%`, el('small', { text: 'match' })));
  ring.style.setProperty('--score', String(score));
  return ring;
}

const names = (list, max = 4) => {
  const n = list.map((x) => x.name);
  return n.length <= max ? n.join(', ') : `${n.slice(0, max).join(', ')} +${n.length - max}`;
};

function recipeCard(r) {
  const hasScore = typeof r.score === 'number';
  const thumb = r.thumb ? el('img', {
    src: `${r.thumb}/medium`, srcset: `${r.thumb}/small 200w, ${r.thumb}/medium 350w, ${r.thumb}/large 500w`,
    sizes: '(max-width: 600px) 100vw, 350px', width: 350, height: 263, loading: 'lazy', alt: '',
  }) : el('img', { src: '/icons/icon.svg', width: 350, height: 263, alt: '' });
  const meta = [r.category, r.area].filter(Boolean).join(' · ');
  const realMissing = hasScore ? r.missing.filter((m) => !m.staple) : [];
  return el('li', {}, el('article', { class: 'recipe-card' },
    el('div', { class: 'thumb' }, thumb, hasScore ? scoreRing(r.score) : null),
    el('div', { class: 'body' },
      el('h3', {}, el('a', { href: `/recipe/?id=${encodeURIComponent(r.id)}` }, r.title)),
      meta ? el('p', { class: 'meta', text: meta }) : null,
      hasScore ? el('p', { class: 'meta score-summary', text: r.summary ?? summaryLine(r.have.length, r.missing.length, r.missing.filter((m) => !m.staple && !m.seasoning).length, r.have.length + r.missing.length) }) : null,
      hasScore ? el('ul', { class: 'reasons' }, ...r.reasons.filter((t) => !t.startsWith('You have ')).slice(0, 2).map((t) => el('li', { text: t }))) : el('p', { class: 'meta', text: 'Open it to see which ingredients you have.' }),
      hasScore && r.have.length ? el('p', { class: 'ing-line' }, el('span', { class: 'badge badge-have' }, 'Have'), ' ', names(r.have)) : null,
      hasScore && realMissing.length ? el('p', { class: 'ing-line' }, el('span', { class: 'badge badge-missing' }, 'Missing'), ' ', names(realMissing)) : null,
      r.foundWith?.length ? el('p', { class: 'ing-line', text: `Found with: ${r.foundWith.join(', ')}` }) : null,
    )));
}

function renderResults({ title, items, note }) {
  $('results-title').textContent = title;
  $('results-count').textContent = items.length ? plural(items.length, 'recipe') : '';
  const body = [];
  if (note) body.push(el('p', { class: 'notice warn small', text: note }));
  body.push(el('ul', { class: 'cards' }, ...items.map(recipeCard)));
  $('results-body').replaceChildren(...body);
}

/** Rebuild a meal record from a match result (have ∪ missing = every ingredient) to re-score locally. */
const toMeal = (r) => {
  const all = [...r.have, ...r.missing];
  const meal = { idMeal: r.id, strMeal: r.title, strMealThumb: r.thumb, strCategory: r.category, strArea: r.area };
  all.forEach((x, i) => { meal[`strIngredient${i + 1}`] = x.name; meal[`strMeasure${i + 1}`] = x.measure; });
  return meal;
};

function rescore() {
  if (!lastResults || !lastResults.items.some((r) => typeof r.score === 'number')) return;
  const pantry = getPantry();
  const assumeStaples = getAssumeStaples();
  const items = rank(lastResults.items.map((r) => (typeof r.score === 'number' ? { ...scoreMeal(toMeal(r), pantry, { assumeStaples }), foundWith: r.foundWith } : r)));
  lastResults.items = items;
  const added = pantry.filter((p) => !lastResults.searched.includes(p));
  renderResults({ title: lastResults.title, items, note: lastResults.kind === 'match' && added.length && lastResults.searched.length < MAX_FILTER_INGREDIENTS ? `Scores updated for ${plural(pantry.length, 'ingredient')}. Search again to find more recipes with ${added.join(', ')}.` : lastResults.note });
  announce(`Updated for ${plural(pantry.length, 'ingredient')}.`);
}

async function run(kind, loader) {
  if (!state.session) { location.assign(signInUrl('/')); return; }
  inflight?.abort();
  const ctrl = new AbortController();
  inflight = ctrl;
  $('results').hidden = false;
  setBusy(true);
  showSkeleton();
  announce('Searching…');
  try {
    const out = await loader(ctrl.signal);
    if (ctrl.signal.aborted) return;
    lastResults = { kind, ...out };
    if (!out.items.length) {
      $('results-title').textContent = out.title;
      $('results-count').textContent = '';
      $('results-body').replaceChildren(stateBlock(out.emptyTitle, out.emptyMessage, [
        el('button', { class: 'btn btn-outline', type: 'button', onclick: () => setMode('categories') }, 'Browse Categories'),
      ]));
      announce(out.emptyTitle);
    } else {
      renderResults(out);
      announce(`${plural(out.items.length, 'recipe')} found.`);
    }
    focusHeading($('results-title'));
  } catch (err) {
    if (err?.name === 'AbortError' || err instanceof AuthRequiredError) return;
    showError(err?.code ?? 'upstream_error', () => run(kind, loader));
    announce((ERROR_COPY[err?.code] ?? ERROR_COPY.upstream_error)[0]);
  } finally {
    if (inflight === ctrl) setBusy(false);
  }
}

function findByIngredients() {
  const pantry = getPantry();
  if (!pantry.length) { announce('Add at least one ingredient.'); $('pantry-input').focus(); return; }
  const staples = getAssumeStaples() ? '1' : '0';
  return run('match', async (signal) => {
    const body = await api(`/api/meals/match?i=${encodeURIComponent(pantry.join(','))}&staples=${staples}`, signal);
    const searched = body.meta?.searched ?? pantry.slice(0, MAX_FILTER_INGREDIENTS);
    const notes = [];
    if (pantry.length > searched.length) notes.push(`TheMealDB's free API filters by one ingredient at a time, so we searched with your first ${searched.length} and scored every recipe against all ${pantry.length}.`);
    if (body.meta?.partial) notes.push('Some recipes couldn\'t load, so this list may be shorter than usual.');
    if (body.meta?.candidates > body.results.length) notes.push(`Showing the ${body.results.length} best of ${body.meta.candidates} recipes that use at least one of your ingredients.`);
    return {
      title: `Recipes with ${searched.join(', ')}`, items: body.results, searched, note: notes.join(' '),
      emptyTitle: `No recipes with ${searched.join(', ')}`, emptyMessage: 'Try a broader ingredient like chicken or rice, or browse a category.',
    };
  });
}

function findByName(term) {
  const t = term.trim();
  if (!t) { announce('Type a meal name.'); $('name-input').focus(); return; }
  return run('search', async (signal) => {
    const body = await api(`/api/meals/search?s=${encodeURIComponent(t)}`, signal);
    const pantry = getPantry();
    const items = pantry.length ? rank(body.meals.map((m) => scoreMeal(m, pantry, { assumeStaples: getAssumeStaples() })))
      : body.meals.map((m) => ({ id: m.idMeal, title: m.strMeal, thumb: m.strMealThumb, category: m.strCategory, area: m.strArea }));
    return {
      title: `Meals named “${t}”`, items, searched: pantry,
      note: pantry.length ? '' : 'Add ingredients you have to see a match score for each meal.',
      emptyTitle: `No meals named “${t}”`, emptyMessage: 'TheMealDB matches meal names, so try a shorter name like “curry” or “pie”.',
    };
  });
}

function browseCategory(name) {
  return run('category', async (signal) => {
    const body = await api(`/api/meals/filter?c=${encodeURIComponent(name)}`, signal);
    return {
      title: `${name} recipes`, items: body.meals.map((m) => ({ id: m.idMeal, title: m.strMeal, thumb: m.strMealThumb })), searched: [],
      note: 'Category lists don\'t include ingredients, so open a recipe to see what you have.',
      emptyTitle: `No ${name} recipes`, emptyMessage: 'Try another category.',
    };
  });
}

async function loadCategories() {
  const grid = $('category-grid');
  if (grid.dataset.loaded === '1' || !state.session) return;
  grid.setAttribute('aria-busy', 'true');
  try {
    const body = await api('/api/meals/categories');
    grid.replaceChildren(...body.categories.map((c) => el('li', {}, el('button', { type: 'button', onclick: () => browseCategory(c.strCategory) },
      c.strCategoryThumb ? el('img', { src: c.strCategoryThumb, alt: '', width: 96, height: 60, loading: 'lazy' }) : null, c.strCategory))));
    grid.dataset.loaded = '1';
  } catch (err) {
    if (err instanceof AuthRequiredError) return;
    const [title, message] = ERROR_COPY[err?.code] ?? ERROR_COPY.upstream_error;
    grid.replaceChildren(el('li', {}, stateBlock(title, message, [el('button', { class: 'btn btn-primary', type: 'button', onclick: loadCategories }, 'Try Again')])));
  } finally {
    grid.setAttribute('aria-busy', 'false');
  }
}

function showSaved() {
  const saved = listSaved();
  $('results').hidden = false;
  lastResults = null;
  if (!saved.length) {
    $('results-title').textContent = 'Saved recipes';
    $('results-count').textContent = '';
    $('results-body').replaceChildren(stateBlock('No saved recipes yet', 'Open a recipe and tap Save for Offline to keep it on this device.'));
  } else {
    const pantry = getPantry();
    renderResults({ title: 'Saved recipes', items: saved.map(({ meal }) => (pantry.length ? scoreMeal(meal, pantry, { assumeStaples: getAssumeStaples() }) : { id: meal.idMeal, title: meal.strMeal, thumb: meal.strMealThumb, category: meal.strCategory, area: meal.strArea })) });
  }
  focusHeading($('results-title'));
  announce(`${plural(saved.length, 'saved recipe')}.`);
}

function setMode(mode) {
  for (const m of ['ingredients', 'name', 'categories']) {
    $(`panel-${m}`).hidden = m !== mode;
    const radio = $(`mode-${m}`);
    if (radio) radio.checked = m === mode;
  }
  if (mode === 'categories') loadCategories();
}

async function loadIngredientList() {
  try {
    const cached = sessionStorage.getItem('foodai.ingredients');
    if (cached) { ingredientOptions = JSON.parse(cached); return; }
    const body = await api('/api/meals/list?type=i');
    if (body.items?.length) {
      ingredientOptions = body.items;
      sessionStorage.setItem('foodai.ingredients', JSON.stringify(body.items));
    }
  } catch { /* fall back to the built-in list */ }
}

async function init() {
  renderChips();
  $('staples').checked = getAssumeStaples();
  $('staples').addEventListener('change', (e) => { setAssumeStaples(e.target.checked); rescore(); });
  createCombobox({ input: $('pantry-input'), listbox: $('pantry-options'), getOptions: () => ingredientOptions, onSelect: addIngredient });
  $('pantry-form').addEventListener('submit', (e) => { e.preventDefault(); addIngredient($('pantry-input').value); });
  $('clear-pantry').addEventListener('click', () => { setPantry([]); renderChips(); announce('Cleared your ingredients.'); $('pantry-input').focus(); });
  $('find-btn').addEventListener('click', findByIngredients);
  $('name-form').addEventListener('submit', (e) => { e.preventDefault(); findByName($('name-input').value); });
  for (const m of ['ingredients', 'name', 'categories']) $(`mode-${m}`).addEventListener('change', () => setMode(m));
  $('saved-btn').addEventListener('click', showSaved);

  state = await shell;
  const signedOut = !state.session;
  $('signin-card').hidden = !signedOut;
  if (state.configError === 'config_missing') {
    $('signin-card').replaceChildren(el('h2', { text: 'Sign-in isn\'t set up yet' }), el('p', { class: 'muted', text: 'This site is missing its Supabase settings. The site owner needs to add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in Netlify.' }));
  }
  $('find-btn').textContent = signedOut ? 'Sign In to Find Recipes' : 'Find Recipes';
  if (!signedOut) loadIngredientList();
  if (new URLSearchParams(location.search).get('view') === 'saved') showSaved();
}

init();
