// /auth/ : sign in, create account, Continue with Google, forgot password (supabase-auth-engineer + Wren copy).
// Never reveals whether an account exists. Never puts anything role-like into signUp metadata (D8).
import '../app-shell.js'; // header, nav state, SW registration; the shell shows no Sign In button on /auth pages
import { getSupabase, getSession, friendlyAuthError } from './client.js';
import { el, announce, safeNext, focusHeading } from '../ui.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const next = safeNext(params.get('next') ?? sessionStorage.getItem('foodai.next') ?? '/');
const CALLBACK = `${location.origin}/auth/callback/`;
const RESET = `${location.origin}/auth/reset/`;
let mode = 'signin';

function message(text, kind = 'error') {
  const box = $('auth-message');
  box.hidden = !text;
  box.className = `notice ${kind}`;
  box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  box.textContent = text ?? '';
}

function setMode(m) {
  mode = m;
  $('mode-signin').checked = m === 'signin';
  $('mode-signup').checked = m === 'signup';
  $('password').setAttribute('autocomplete', m === 'signup' ? 'new-password' : 'current-password');
  $('password-hint').hidden = m !== 'signup';
  $('submit-btn').textContent = m === 'signup' ? 'Create Account' : 'Sign In';
  $('auth-title').textContent = m === 'signup' ? 'Create your account' : 'Sign in';
  $('forgot-btn').hidden = m === 'signup';
  message(null);
}

async function busy(button, label, fn) {
  const old = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try { return await fn(); } finally { button.disabled = false; button.textContent = old; }
}

async function onSubmit(e) {
  e.preventDefault();
  const email = $('email').value.trim();
  const password = $('password').value;
  if (!email || !password) { message('Enter your email and password.'); (email ? $('password') : $('email')).focus(); return; }
  const sb = await getSupabase().catch(() => null);
  if (!sb) { message('Sign-in isn\'t available right now. Try again later.'); return; }
  sessionStorage.setItem('foodai.next', next);
  await busy($('submit-btn'), mode === 'signup' ? 'Creating…' : 'Signing In…', async () => {
    if (mode === 'signup') {
      if (password.length < 8) { message('Choose a longer password: at least 8 characters.'); $('password').focus(); return; }
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: CALLBACK } });
      if (error && !/already/i.test(error.message ?? '')) { message(friendlyAuthError(error)); return; }
      if (data?.session) { location.assign(next); return; }
      $('auth-form').reset();
      message('Check your email to confirm your account. The link opens this app.', 'ok');
      announce('Check your email to confirm your account.');
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) { message(friendlyAuthError(error)); $('password').select(); return; }
      announce('Signed in.');
      location.assign(next);
    }
  });
}

async function onGoogle() {
  const sb = await getSupabase().catch(() => null);
  if (!sb) { message('Sign-in isn\'t available right now. Try again later.'); return; }
  sessionStorage.setItem('foodai.next', next);
  $('google-btn').disabled = true;
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: CALLBACK } }); // navigates away
  if (error) { $('google-btn').disabled = false; message(friendlyAuthError(error)); }
}

async function onReset(e) {
  e.preventDefault();
  const email = $('reset-email').value.trim();
  if (!email) { message('Enter your email.'); $('reset-email').focus(); return; }
  const sb = await getSupabase().catch(() => null);
  if (!sb) { message('Password reset isn\'t available right now. Try again later.'); return; }
  await busy($('reset-submit'), 'Sending…', async () => {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: RESET });
    if (error && (error.status === 429 || /rate_limit/.test(error.code ?? ''))) { message(friendlyAuthError(error)); return; }
    message('If an account exists for that email, we sent a reset link.', 'ok'); // same text either way
  });
}

async function init() {
  $('mode-signin').addEventListener('change', () => setMode('signin'));
  $('mode-signup').addEventListener('change', () => setMode('signup'));
  $('auth-form').addEventListener('submit', onSubmit);
  $('google-btn').addEventListener('click', onGoogle);
  $('forgot-btn').addEventListener('click', () => { $('reset-panel').hidden = false; $('reset-email').value = $('email').value; focusHeading($('reset-title')); });
  $('reset-cancel').addEventListener('click', () => { $('reset-panel').hidden = true; $('forgot-btn').focus(); });
  $('reset-form').addEventListener('submit', onReset);
  setMode(params.get('mode') === 'signup' ? 'signup' : 'signin');
  if (params.get('reset') === '1') { $('reset-panel').hidden = false; }
  if (params.get('signedout') === '1') message('You\'re signed out on this device.', 'ok');
  if (params.get('error') === 'link') message('That link has expired or was opened in another browser. Request a new one below.');

  try {
    const session = await getSession();
    if (session) {
      $('signed-in').hidden = false;
      $('signed-in-email').textContent = session.user?.email ?? '';
      $('continue-link').setAttribute('href', next);
    }
  } catch (err) {
    message(err?.code === 'config_missing' ? 'Sign-in isn\'t set up yet: the site owner needs to add the Supabase settings in Netlify.' : 'Sign-in isn\'t available right now. Check your connection and try again.');
    for (const b of document.querySelectorAll('#auth-form button, #google-btn')) b.disabled = true;
  }
}

init();
