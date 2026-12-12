// Ingredient autocomplete: WAI-ARIA APG "editable combobox with list autocomplete" (frontend-engineer knowledge).
// DOM focus stays on the input; the highlighted option is exposed with aria-activedescendant.
import { announce } from './ui.js';

export function createCombobox({ input, listbox, getOptions, onSelect, max = 8 }) {
  let options = [];
  let active = -1;
  let timer;
  const open = () => { listbox.hidden = false; input.setAttribute('aria-expanded', 'true'); };
  const close = () => { listbox.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
  const highlight = (i) => {
    active = i;
    [...listbox.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
    if (i >= 0) { input.setAttribute('aria-activedescendant', listbox.children[i].id); listbox.children[i].scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const render = () => {
    const q = input.value.trim().toLowerCase();
    const all = getOptions();
    const starts = all.filter((o) => o.toLowerCase().startsWith(q));
    const contains = all.filter((o) => !o.toLowerCase().startsWith(q) && o.toLowerCase().includes(q));
    options = q ? [...starts, ...contains].slice(0, max) : [];
    listbox.replaceChildren(...options.map((text, i) => {
      const li = document.createElement('li');
      li.id = `${listbox.id}-opt-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.textContent = text;
      li.addEventListener('pointerdown', (e) => { e.preventDefault(); accept(i); });
      return li;
    }));
    active = -1;
    input.removeAttribute('aria-activedescendant');
    options.length ? open() : close();
    clearTimeout(timer);
    timer = setTimeout(() => { if (q) announce(options.length ? `${options.length} suggestion${options.length === 1 ? '' : 's'}` : 'No suggestions'); }, 500);
  };
  const accept = (i) => {
    if (i < 0 || i >= options.length) return;
    const value = options[i];
    close();
    onSelect(value);
  };
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', listbox.id);
  input.addEventListener('input', render);
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (listbox.hidden) render(); if (options.length) highlight((active + 1) % options.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (options.length) highlight(active <= 0 ? options.length - 1 : active - 1); }
    else if (e.key === 'Enter') { if (active >= 0) { e.preventDefault(); accept(active); } else close(); } // typed text: the form adds it
    else if (e.key === 'Escape') { if (!listbox.hidden) { e.preventDefault(); close(); } else input.value = ''; }
  });
  return { close };
}
