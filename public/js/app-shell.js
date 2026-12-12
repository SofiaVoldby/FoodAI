// Shared page shell (frontend-engineer + pwa-mobile-expert): account area, Agents tab visibility (UX only),
// current-page marker, offline banner, service-worker registration with a user-controlled update, install button.
import { getSupabase, getSession, getRole, signOut, signInUrl } from './auth/client.js';
import { el, announce } from './ui.js';

function markCurrentNav() {
  const path = location.pathname.replace(/index\.html$/, '');
  for (const a of document.querySelectorAll('.tabbar a, .site-footer a')) {
    const href = a.getAttribute('href');
    const current = href === '/' ? path === '/' || path.startsWith('/recipe') : path.startsWith(href);
    if (current && a.closest('.tabbar')) a.setAttribute('aria-current', 'page');
  }
}

function offlineBanner() {
  const banner = document.getElementById('offline-banner');
  if (!banner) return;
  const update = (announceIt) => {
    banner.hidden = navigator.onLine;
    if (announceIt) announce(navigator.onLine ? 'You\'re back online.' : 'You\'re offline. Showing saved recipes.');
  };
  addEventListener('online', () => update(true));
  addEventListener('offline', () => update(true));
  update(false);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const notice = document.getElementById('update-notice');
  const show = (worker) => {
    if (!notice) return;
    notice.hidden = false;
    announce('A new version is available.');
    notice.querySelector('button')?.addEventListener('click', () => worker.postMessage('SKIP_WAITING'), { once: true });
  };
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) show(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) show(w); });
    });
  }).catch(() => { /* PWA features are progressive */ });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !notice || notice.hidden) return;
    reloading = true;
    location.reload();
  });
}

function installUI() {
  const button = document.getElementById('install-btn');
  const iosHelp = document.getElementById('ios-install');
  if (!button) return;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) return;
  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; button.hidden = false; });
  button.addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice.catch(() => null);
    deferred = null;
    button.hidden = true;
  });
  addEventListener('appinstalled', () => { button.hidden = true; announce('Sof Food AI is installed.'); });
  const ua = navigator.userAgent;
  if (iosHelp && (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1))) iosHelp.hidden = false;
}

function renderAccount(state) {
  const box = document.getElementById('account');
  if (!box) return;
  box.replaceChildren();
  if (state.session) {
    const email = state.session.user?.email ?? 'Signed in';
    box.append(
      el('span', { class: 'small muted account-email', title: email }, el('span', { class: 'visually-hidden', text: 'Signed in as ' }), email.length > 24 ? `${email.slice(0, 22)}…` : email),
      el('button', { class: 'btn btn-plain', type: 'button', id: 'signout-btn', onclick: async () => {
        await signOut();
        location.assign('/auth/?signedout=1');
      } }, 'Sign Out'),
    );
  } else if (!location.pathname.startsWith('/auth')) {
    box.append(el('a', { class: 'btn btn-primary', href: signInUrl(), id: 'signin-link' }, 'Sign In'));
  }
  for (const node of document.querySelectorAll('[data-requires-role="super_admin"]')) node.hidden = state.role !== 'super_admin';
}

async function init() {
  markCurrentNav();
  offlineBanner();
  registerServiceWorker();
  installUI();
  const state = { session: null, role: null, configError: null };
  try {
    state.session = await getSession();
    state.role = state.session ? await getRole() : null;
  } catch (err) {
    state.configError = err?.code ?? 'config_unavailable';
  }
  renderAccount(state);
  try {
    const sb = await getSupabase();
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && session?.user?.id !== state.session?.user?.id)) {
        state.session = session; state.role = null; renderAccount(state);
      }
    });
  } catch { /* config unavailable: already shown */ }
  document.documentElement.dataset.auth = state.session ? (state.role ?? 'unknown') : 'signed-out';
  return state;
}

export const shell = init();
