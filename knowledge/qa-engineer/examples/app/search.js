// Minimal search page under test (the real one lives in public/js/).
const form = document.querySelector('#search');
const input = document.querySelector('#ingredient');
const status = document.querySelector('#status');
const error = document.querySelector('#error');
const results = document.querySelector('#results');
const list = document.querySelector('#list');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const term = input.value.trim();
  if (!term) return;
  error.textContent = '';
  list.replaceChildren();
  results.setAttribute('aria-busy', 'true');
  status.textContent = 'Searching…';
  try {
    const res = await fetch(`/api/meals/filter?i=${encodeURIComponent(term.replace(/\s+/g, '_'))}`);
    if (!res.ok) throw new Error(String(res.status));
    const { meals } = await res.json();
    for (const m of meals) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `/recipe.html?id=${encodeURIComponent(m.idMeal)}`;
      a.textContent = m.strMeal;                   // textContent, never innerHTML
      li.append(a);
      list.append(li);
    }
    status.textContent = meals.length ? `${meals.length} recipes found` : `No recipes found with ${term}.`;
  } catch {
    status.textContent = '';
    error.textContent = 'TheMealDB is unavailable right now. Try again.';
  } finally {
    results.setAttribute('aria-busy', 'false');
  }
});
