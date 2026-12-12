// /auth/callback/ : OAuth (Google) and email-confirmation PKCE landing page. Exchanges ?code= once, removes it from
// the URL, then goes to a same-origin path only. Errors arrive in the query or fragment; shown generically.
import { getSupabase } from './client.js';
import { safeNext } from '../ui.js';

const $ = (id) => document.getElementById(id);
const fail = (text) => {
  $('callback-title').textContent = 'We couldn\'t sign you in';
  const p = $('callback-message');
  p.textContent = text;
  p.setAttribute('role', 'alert');
  $('callback-actions').hidden = false;
  $('callback-spinner').hidden = true;
};

async function run() {
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const code = query.get('code');
  const errorCode = query.get('error_code') ?? hash.get('error_code') ?? query.get('error') ?? hash.get('error');
  history.replaceState(null, '', location.pathname); // never leave ?code= or error text in the URL / history
  if (errorCode || !code) {
    fail(errorCode === 'otp_expired' ? 'This link has expired. Request a new one.' : 'The sign-in didn\'t complete. Try again.');
    return;
  }
  try {
    const sb = await getSupabase();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) { fail('This link has expired or was opened in another browser. Open it on the device where you started, or request a new one.'); return; }
    const next = safeNext(sessionStorage.getItem('foodai.next') ?? '/');
    sessionStorage.removeItem('foodai.next');
    location.replace(next);
  } catch {
    fail('Sign-in isn\'t available right now. Check your connection and try again.');
  }
}
run();
