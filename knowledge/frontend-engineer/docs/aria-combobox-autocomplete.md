# ARIA combobox (ingredient autocomplete)

**Sources**
- WAI-ARIA Authoring Practices, Combobox pattern: https://www.w3.org/WAI/ARIA/apg/patterns/combobox/
- APG example "Editable Combobox With List Autocomplete": https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/
- MDN `combobox` role: https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/combobox_role

## Markup

```html
<label for="ingredient">Ingredient</label>
<input id="ingredient" type="text" role="combobox"
       aria-autocomplete="list" aria-expanded="false" aria-controls="ingredient-list">
<ul id="ingredient-list" role="listbox" aria-label="Ingredient suggestions" hidden></ul>
<!-- options: <li id="opt-3" role="option" aria-selected="false">Chicken Breast</li> -->
```

- `role="combobox"` on the `<input>`; `aria-controls` → the listbox id; `aria-expanded` true only while the popup is shown.
- `aria-autocomplete="list"`: suggestions are shown in a list; the input text isn't auto-completed inline.
- **DOM focus stays on the input.** The highlighted option is announced through `aria-activedescendant="<option id>"` on the input, and that option gets `aria-selected="true"`.
- Each option has `role="option"` and a unique `id`.
- Keep the visible `<label>` (an accessible name is required).

## Keyboard (APG)

| Key | Behaviour |
|---|---|
| Down Arrow | Open the list if closed; move to the next option (wrap optional) |
| Up Arrow | Move to the previous option |
| Alt + Down Arrow | Open the list without moving the highlight |
| Enter | Accept the highlighted option, close the list |
| Escape | Close the list; if already closed, clear the input (APG optional) |
| Typing | Filters the list; clears `aria-activedescendant` |

Pointer: clicking an option accepts it. Use `pointerdown` + `preventDefault()` on the listbox so the input keeps focus.

## FoodAI specifics

- Suggestions come from `/api/meals/list?type=i` (cached for 24 h), filtered on the client. Show at most 8.
- Announce the count with the page's status region ("5 suggestions") — debounced, not on every keystroke.
- Option touch targets ≥ 44 px tall (Apple HIG).
