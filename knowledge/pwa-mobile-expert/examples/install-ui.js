// Worked example: in-app install on Chromium, Add to Home Screen help on iOS.
// Pattern from web.dev "Installation prompt"; iOS has no beforeinstallprompt (MDN).
export function initInstallUI({ button, iosHelp, storage = localStorage, win = window }) {
  let deferred = null;
  const standalone = win.matchMedia('(display-mode: standalone)').matches || win.navigator.standalone === true;
  button.hidden = true;
  iosHelp.hidden = true;
  if (standalone) return { state: () => 'installed' };

  win.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    button.hidden = false;
    iosHelp.hidden = true;
  });
  button.addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    button.hidden = true;
    button.dataset.outcome = outcome;
  });
  win.addEventListener('appinstalled', () => { button.hidden = true; });

  // Best-effort iOS check; never gate features on it.
  const ua = win.navigator.userAgent;
  const looksIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && win.navigator.maxTouchPoints > 1);
  if (looksIOS && storage.getItem('iosHelpDismissed') !== '1') {
    iosHelp.hidden = false;
    iosHelp.querySelector('button')?.addEventListener('click', () => {
      iosHelp.hidden = true;
      storage.setItem('iosHelpDismissed', '1');
    });
  }
  return { state: () => (deferred ? 'promptable' : 'idle') };
}
