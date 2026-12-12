// /auth/reset/ : choose a new password after a recovery link (PKCE ?code= or a session from /auth/confirm/).
import { getSupabase, friendlyAuthError } from './client.js';
import { announce, focusHeading } from '../ui.js';

const $ = (id) => document.getElementById(id);
const msg = (text, kind = 'error') => { const b = $('reset-message'); b.hidden = !text; b.className = `notice ${kind}`; b.setAttribute('role', kind === 'error' ? 'alert' : 'status'); b.textContent = text ?? ''; };

async function run() {
  const code = new URLSearchParams(location.search).get('code');
  history.replaceState(null, '', location.pathname);
  let sb;
  try { sb = await getSupabase(); } catch { msg('Password reset isn\'t available right now. Try again later.'); return; }
  if (code) {
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) { $('expired').hidden = false; focusHeading($('expired-title')); return; }
  }
  const { data } = await sb.auth.getSession();
  if (!data.session) { $('expired').hidden = false; focusHeading($('expired-title')); return; }
  $('reset-form').hidden = false;
  $('new-password').focus();
  $('reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = $('new-password').value;
    const b = $('confirm-password').value;
    if (a.length < 8) { msg('Choose a longer password: at least 8 characters.'); $('new-password').focus(); return; }
    if (a !== b) { msg('The passwords don\'t match.'); $('confirm-password').focus(); return; }
    $('save-password').disabled = true;
    const { error } = await sb.auth.updateUser({ password: a });
    $('save-password').disabled = false;
    if (error) { msg(friendlyAuthError(error)); return; }
    $('reset-form').hidden = true;
    $('done').hidden = false;
    msg('Your password is changed.', 'ok');
    announce('Your password is changed.');
    focusHeading($('done-title'));
  });
  $('signout-everywhere').addEventListener('click', async () => {
    await sb.auth.signOut({ scope: 'global' }); // explicit second action after a reset (docs/04 §4.5.1)
    location.assign('/auth/?signedout=1');
  });
}
run();
