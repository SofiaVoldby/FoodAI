// Recipe detail (frontend-engineer; flow by Wren). Image, ingredients with measures and Have / Probably / Missing
// badges, numbered method, links, TheMealDB attribution, Save for Offline. Works offline from the saved copy.
import { shell } from './app-shell.js';
import { authFetch, signInUrl, AuthRequiredError } from './auth/client.js';
import { el, icon, announce, focusHeading, safeHttpUrl } from './ui.js';
import { ingredients, steps, scoreMeal } from './matching.js';
import { getPantry, addToPantry, getAssumeStaples } from './pantry.js';
import { getSaved, isSaved, save, unsave } from './saved.js';

const $ = (id) => document.getElementById(id);
const id = new URLSearchParams(location.search).get('id') ?? '';
let meal = null;

function showState(title, message, actions = [], alert = false) {
  const block = el('div', { class: 'state' }, el('h1', { text: title }), el('p', { text: message }), actions.length ? el('div', { class: 'actions' }, ...actions) : null);
  if (alert) block.setAttribute('role', 'alert');
  $('recipe').replaceChildren(block);
  $('recipe').setAttribute('aria-busy', 'false');
  focusHeading(block.querySelector('h1'));
}

function scoreRing(score) {
  const ring = el('div', { class: 'score inline', role: 'img', 'aria-label': `${score} percent match` }, el('span', {}, `${score}%`, el('small', { text: 'match' })));
  ring.style.setProperty('--score', String(score));
  return ring;
}

function badge(how) {
  if (how === 'exact' || how === 'staple') return el('span', { class: 'badge badge-have' }, how === 'staple' ? 'Have (basic)' : 'Have');
  if (how === 'probably') return el('span', { class: 'badge badge-probably' }, 'Probably have');
  return el('span', { class: 'badge badge-missing' }, 'Missing');
}

function render() {
  const pantry = getPantry();
  const s = scoreMeal(meal, pantry, { assumeStaples: getAssumeStaples() });
  const status = new Map([...s.have.map((h) => [h.name, h.how]), ...s.missing.map((m) => [m.name, null])]);
  const thumb = meal.strMealThumb;
  const youtube = meal.strYoutube ? safeHttpUrl(meal.strYoutube) : null;
  const source = meal.strSource ? safeHttpUrl(meal.strSource) : null;
  const pageUrl = `https://www.themealdb.com/meal/${encodeURIComponent(meal.idMeal)}`;
  const method = steps(meal.strInstructions);
  const tags = (meal.strTags ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  const saved = isSaved(meal.idMeal);

  const saveBtn = el('button', { class: 'btn btn-primary', type: 'button', id: 'save-btn', 'aria-pressed': String(saved) },
    icon('star', { filled: saved }), saved ? 'Saved for Offline' : 'Save for Offline');
  saveBtn.addEventListener('click', () => {
    if (isSaved(meal.idMeal)) { unsave(meal.idMeal); announce('Removed from saved recipes.'); }
    else if (save(meal)) announce('Saved for offline.');
    else announce('This device has no room to save the recipe.');
    render();
    $('save-btn').focus();
  });

  $('recipe').replaceChildren(
    el('div', { class: 'grid-2' },
      el('div', { class: 'sticky-col' },
        el('div', { class: 'recipe-hero' }, thumb
          ? el('img', { src: `${thumb}/large`, srcset: `${thumb}/medium 350w, ${thumb}/large 500w, ${thumb} 700w`, sizes: '(max-width: 900px) 100vw, 400px', width: 700, height: 525, alt: meal.strMeal })
          : el('img', { src: '/icons/icon.svg', width: 700, height: 525, alt: '' })),
        el('div', { class: 'recipe-title' },
          el('h1', { id: 'recipe-title', text: meal.strMeal }),
          el('ul', { class: 'tags', 'aria-label': 'Category, cuisine and tags' },
            ...[meal.strCategory, meal.strArea, ...tags].filter(Boolean).map((t) => el('li', {}, el('span', { class: 'badge badge-neutral', text: t }))))),
        el('section', { class: 'card match-card', 'aria-labelledby': 'match-h' },
          scoreRing(s.score),
          el('div', {},
            el('h2', { id: 'match-h', text: pantry.length ? 'Your match' : 'Add your ingredients' }),
            pantry.length ? el('p', { class: 'score-summary', text: s.summary }) : null,
            pantry.length ? el('ul', {}, ...s.reasons.filter((r) => !r.startsWith('You have ')).map((r) => el('li', { text: r })))
              : el('p', { class: 'muted' }, 'Add what you have on the ', el('a', { href: '/' }, 'Cook'), ' page to see what you\'re missing.'),
            el('p', { class: 'small muted' }, el('a', { href: '/how-it-works/#score' }, 'How the score works'))))),
      el('div', {},
        el('section', { class: 'card', 'aria-labelledby': 'ing-h' },
          el('h2', { id: 'ing-h', text: `Ingredients (${s.total})` }),
          el('ul', { class: 'ingredients' }, ...ingredients(meal).map((ing) => {
            const how = status.get(ing.name);
            const missing = how === null || how === undefined;
            return el('li', {},
              el('div', {}, el('div', { class: 'name', text: ing.name }), ing.measure ? el('div', { class: 'measure', text: ing.measure }) : null),
              el('div', { class: 'row' }, badge(missing ? null : how),
                missing ? el('button', { class: 'btn btn-plain', type: 'button', 'aria-label': `I have ${ing.name}`, onclick: () => {
                  addToPantry(ing.name); announce(`Added ${ing.name} to your ingredients.`); render();
                } }, icon('plus')) : null));
          }))),
        el('section', { class: 'card', 'aria-labelledby': 'method-h' },
          el('h2', { id: 'method-h', text: 'Method' }),
          method.length ? el('ol', { class: 'method' }, ...method.map((t) => el('li', { text: t })))
            : el('div', {}, el('h3', { text: 'Instructions not available' }), el('p', { class: 'muted', text: 'Open the original recipe for the method.' }),
              el('a', { class: 'btn btn-outline', href: source ?? pageUrl, rel: 'noopener noreferrer', target: '_blank' }, 'Open Original'))),
        (youtube || source) ? el('section', { class: 'card', 'aria-labelledby': 'links-h' },
          el('h2', { id: 'links-h', text: 'More' }),
          el('ul', { class: 'link-list' },
            youtube ? el('li', {}, el('a', { href: youtube, rel: 'noopener noreferrer', target: '_blank' }, el('strong', { text: 'Watch on YouTube' }), el('span', { text: 'Opens in a new tab' }))) : null,
            source ? el('li', {}, el('a', { href: source, rel: 'noopener noreferrer', target: '_blank' }, el('strong', { text: 'Original recipe' }), el('span', { text: new URL(source).hostname }))) : null)) : null,
        el('p', { class: 'attribution' }, 'Recipe data and imagery: ', el('a', { href: pageUrl, rel: 'noopener', target: '_blank' }, 'TheMealDB'),
          '. Not an allergen or diet guide: check every ingredient yourself.'))),
    el('div', { class: 'action-bar glass' }, saveBtn),
  );
  $('recipe').setAttribute('aria-busy', 'false');
  document.title = `${meal.strMeal} · Sof Food AI`;
}

async function init() {
  if (!/^\d{1,8}$/.test(id)) {
    showState('Recipe not found', 'This link doesn\'t point to a recipe.', [el('a', { class: 'btn btn-primary', href: '/' }, 'Find Recipes')], true);
    return;
  }
  const state = await shell;
  const saved = getSaved(id);
  if (!state.session) {
    if (saved) { meal = saved; render(); focusHeading($('recipe-title')); return; }
    showState('Sign in to see this recipe', 'Recipes need a free account. It only takes a minute.', [el('a', { class: 'btn btn-primary', href: signInUrl() }, 'Sign In')]);
    return;
  }
  try {
    const res = await authFetch(`/api/meals/lookup?i=${id}`, { headers: { accept: 'application/json' } });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(new Error('x'), { code: body?.error ?? 'upstream_error', status: res.status });
    meal = body.meals?.[0] ?? null;
    if (!meal) { showState('Recipe not found', 'TheMealDB has no recipe with this ID.', [el('a', { class: 'btn btn-primary', href: '/' }, 'Find Recipes')], true); return; }
  } catch (err) {
    if (err instanceof AuthRequiredError) return;
    if (saved) { meal = saved; render(); announce('Showing your saved copy.'); focusHeading($('recipe-title')); return; }
    const offline = !navigator.onLine || err?.code === 'offline';
    showState(offline ? 'You\'re offline' : 'This recipe can\'t load right now',
      offline ? 'This recipe isn\'t saved on this device. Saved recipes still work.' : 'TheMealDB isn\'t responding. Try again in a moment.',
      [el('a', { class: 'btn btn-outline', href: '/?view=saved' }, 'Show Saved'), el('button', { class: 'btn btn-primary', type: 'button', onclick: () => location.reload() }, 'Try Again')], true);
    return;
  }
  render();
  focusHeading($('recipe-title'));
}

init();
