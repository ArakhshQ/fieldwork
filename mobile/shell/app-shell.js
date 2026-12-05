// Internium app shell. scripts/build-web.mjs puts this in front of the web app's own scripts in
// the Android/iPhone build, so the same pages run inside the app with five differences:
//   1. API calls go to the Internium server (the pages are bundled in the app, not served by it).
//   2. The app sells nothing: checkout, preview codes and prices are switched off (store rules;
//      Pro bought on the website still works after signing in).
//   3. Google sign-in happens in the phone's browser and comes back through the app's own address.
//   4. Website pages and outside links open in the browser instead of replacing the app.
//   5. Downloads (Word files, calendar files, exports, the résumé) go to the share sheet.
/* global window, document */
(() => {
  const cfg = window.FIELDWORK_APP_CONFIG || {};
  const cap = window.Capacitor;
  const P = (cap && cap.Plugins) || {};
  const platform = (cap && cap.getPlatform && cap.getPlatform()) || 'web';
  document.documentElement.classList.add('in-app', `in-app-${platform}`);

  // ---- 1 and 2: API calls ---------------------------------------------------------------------
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      const res = await nativeFetch(cfg.api + input, init);
      if (input.split('?')[0] === '/api/config' && res.ok) {
        const c = await res.json();
        if (c.pro) {
          c.pro.checkout = null;
          c.pro.preview = false;
        }
        c.gmail = null; // Google doesn't allow its sign-in inside apps; drafts open in the mail app
        return new Response(JSON.stringify(c), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return res;
    }
    return nativeFetch(input, init);
  };

  // ---- 4 and 5: links, new windows and downloads ------------------------------------------------
  const openWeb = (url) => (P.Browser ? P.Browser.open({ url }) : Promise.resolve(window.location.assign(url)));
  const sitePage = (path) => `${cfg.site}${path}${path.includes('?') ? '&' : '?'}app=1`;
  const EXT = {
    'application/pdf': '.pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'text/calendar': '.ics',
    'application/json': '.json',
    'text/plain': '.txt',
  };

  const toBase64 = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });

  async function shareFile(blobPromise, name) {
    try {
      const blob = await blobPromise;
      const type = (blob.type || '').split(';')[0];
      let file = String(name || 'internium').replace(/[^\w .-]+/g, '').trim() || 'internium';
      if (!/\.[a-z0-9]{2,5}$/i.test(file) && EXT[type]) file += EXT[type];
      const { uri } = await P.Filesystem.writeFile({ path: `shared/${Date.now()}-${file}`, data: await toBase64(blob), directory: 'CACHE', recursive: true });
      await P.Share.share({ title: file, files: [uri] });
    } catch (e) {
      if (!/cancel/i.test((e && e.message) || '')) console.warn('Couldn’t share the file:', e);
    }
  }

  /** Returns true when the app took care of the link. */
  function route(href, download) {
    if (!href) return false;
    if (/^(blob|data):/i.test(href)) {
      shareFile(nativeFetch(href).then((r) => r.blob()), download);
      return true;
    }
    if (href.startsWith('#') || /^(mailto|tel|sms):/i.test(href)) return false; // the system handles these
    if (href.startsWith('/') && !href.startsWith('//')) {
      openWeb(sitePage(href));
      return true;
    }
    if (/^https?:\/\//i.test(href)) {
      openWeb(href);
      return true;
    }
    return false;
  }

  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented) return;
    if (route(a.getAttribute('href'), a.getAttribute('download'))) e.preventDefault();
  });
  // Downloads are often made with a.click() on a short-lived link.
  const nativeClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function click() {
    if (this.hasAttribute('download') && route(this.href, this.getAttribute('download'))) return;
    return nativeClick.call(this);
  };
  const nativeOpen = window.open.bind(window);
  window.open = (url, ...rest) => {
    const u = String(url || '');
    if (route(u, 'fieldwork')) return null;
    if (/^(mailto|tel):/i.test(u)) {
      window.location.href = u;
      return null;
    }
    return nativeOpen(url, ...rest);
  };

  // ---- 3: sign-in comes back through the app's own address (AndroidManifest.xml) -----------------
  const app = {
    platform,
    authRedirect: cfg.authRedirect,
    pendingAuthUrl: '',
    openAuth: (url) => (P.Browser ? P.Browser.open({ url, presentationStyle: 'popover' }) : window.location.assign(url)),
  };
  window.FieldworkApp = app;
  const onAuthUrl = (url) => {
    if (!url || !cfg.authRedirect || !url.startsWith(cfg.authRedirect)) return;
    if (P.Browser && P.Browser.close) P.Browser.close().catch(() => {});
    app.pendingAuthUrl = url;
    window.dispatchEvent(new CustomEvent('fieldwork:auth-url', { detail: url }));
  };
  if (P.App) {
    P.App.addListener('appUrlOpen', ({ url }) => onAuthUrl(url));
    if (P.App.getLaunchUrl) P.App.getLaunchUrl().then((r) => onAuthUrl(r && r.url)).catch(() => {});
  }
})();
