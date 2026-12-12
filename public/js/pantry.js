// The pantry lives on this device only (localStorage), like docs/01 §1.5. No account sync.
import { cleanPantry } from './matching.js';

const KEY = 'foodai.pantry';
const STAPLES = 'foodai.assumeStaples';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export const getPantry = () => cleanPantry(read(KEY, []));
export const setPantry = (list) => { const clean = cleanPantry(list); write(KEY, clean); return clean; };
export const addToPantry = (item) => setPantry([...getPantry(), item]);
export const removeFromPantry = (item) => setPantry(getPantry().filter((p) => p !== item));
export const getAssumeStaples = () => read(STAPLES, false) === true;
export const setAssumeStaples = (v) => write(STAPLES, !!v);
