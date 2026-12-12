// /auth/confirm/ : email links built from {{ .TokenHash }} (Supabase passwords guide, PKCE-friendly: works on any
// device). verifyOtp({ token_hash, type }); recovery → /auth/reset/; otherwise → a same-origin path.
import { getSupabase } from './client.js';
import { safeNext } from '../ui.js';

const $ = (id) => document.getElementById(id);
const TYPES = new Set(['email', 'signup', 'recovery', 'invite', 'email_change', 'magiclink']);

async function run() {
  const q = new URLSearchParams(location.search);
  const tokenHash = q.get('token_hash');
  const type = q.get('type');
  const next = safeNext(q.get('next') ?? '/');
  history.replaceState(null, '', location.pathname);
  const fail = (t) => { $('confirm-title').textContent = 'This link didn\'t work'; const p = $('confirm-message'); p.textContent = t; p.setAttribute('role', 'alert'); $('confirm-actions').hidden = false; $('confirm-spinner').hidden = true; };
  if (!tokenHash || !TYPES.has(type ?? '')) { fail('The link is incomplete. Request a new one.'); return; }
  try {
    const sb = await getSupabase();
    const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) { fail('This link has expired or was already used. Request a new one.'); return; }
    location.replace(type === 'recovery' ? '/auth/reset/' : next);
  } catch {
    fail('We can\'t reach the sign-in service. Check your connection and try again.');
  }
}
run();
