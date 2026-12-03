// Worked example: ingredient autocomplete following the WAI-ARIA APG "editable combobox with list autocomplete".
// DOM focus stays on the input; the highlighted option is exposed with aria-activedescendant.
export function createCombobox({ input, listbox, status, getOptions, onSelect, max = 8 }) {
  let options = [];
  let active = -1;
  let announceTimer;

  const open = () => { listbox.hidden = false; input.setAttribute('aria-expanded', 'true'); };
  const close = () => {
    listbox.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const highlight = (i) => {
    active = i;
    [...listbox.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
    if (i >= 0) {
      input.setAttribute('aria-activedescendant', listbox.children[i].id);
      listbox.children[i].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const render = () => {
    const q = input.value.trim().toLowerCase();
    options = q ? getOptions().filter((o) => o.toLowerCase().includes(q)).slice(0, max) : [];
    listbox.replaceChildren(...options.map((text, i) => {
      const li = document.createElement('li');
      li.id = `${listbox.id}-opt-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.textContent = text;
      return li;
    }));
    active = -1;
    input.removeAttribute('aria-activedescendant');
    options.length ? open() : close();
    clearTimeout(announceTimer);   // announce once typing pauses, not per keystroke
    announceTimer = setTimeout(() => {
      const n = options.length;
      status.textContent = q ? (n ? `${n} suggestion${n === 1 ? '' : 's'}` : 'No suggestions') : '';
    }, 400);
  };
  const accept = (i) => {
    if (i < 0 || i >= options.length) return;
    input.value = options[i];
    close();
    onSelect?.(options[i]);
  };

  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    const isOpen = !listbox.hidden;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) { render(); if (e.altKey) return; }
      if (options.length) highlight(active < options.length - 1 ? active + 1 : 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (isOpen && options.length) highlight(active > 0 ? active - 1 : options.length - 1);
    } else if (e.key === 'Enter') {
      if (isOpen && active >= 0) { e.preventDefault(); accept(active); }
    } else if (e.key === 'Escape') {
      if (isOpen) { e.preventDefault(); close(); } else input.value = '';
    }
  });
  listbox.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the input
  listbox.addEventListener('click', (e) => {
    const li = e.target.closest('[role=option]');
    if (li) accept([...listbox.children].indexOf(li));
  });
  input.addEventListener('blur', close);
  close();
}
