// "Save for offline": a copy of the cleaned recipe record on this device. Cleared on sign-out (shared devices).
const KEY = 'foodai.saved';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } };

export const listSaved = () => Object.values(read()).sort((a, b) => b.savedAt - a.savedAt);
export const getSaved = (id) => read()[id]?.meal ?? null;
export const isSaved = (id) => Boolean(read()[id]);
export function save(meal) { const all = read(); all[meal.idMeal] = { meal, savedAt: Date.now() }; return write(all); }
export function unsave(id) { const all = read(); delete all[id]; return write(all); }
