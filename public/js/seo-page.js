// seo-page.js: small extras for the pages lib/seo.mjs renders (seo builder). site.js still does saving,
// the calendar file and the free email; this file only adds what reads better on the visitor's own device.
import { inApp } from './platform.js';
import { renderReceipt } from './offer-sheet.js';

// The phone app sells nothing: seo.css hides the Pro band and prices under html.from-app.
if (inApp()) document.documentElement.classList.add('from-app');

// The dated receipt beside the trial button, in the visitor's own time zone (the server wrote its own day).
for (const old of document.querySelectorAll('[data-receipt]')) {
  try {
    const fresh = renderReceipt();
    fresh.setAttribute('data-receipt', '');
    old.replaceWith(fresh);
  } catch {
    /* keep the server's receipt */
  }
}

// Phones: once the program card (deadline, pay, Save) has scrolled away, a slim bar keeps the days left
// and Save under the thumb. It steps aside again at the footer. Hidden bars can't take focus (seo.css).
const dock = document.querySelector('[data-dock]');
const card = document.querySelector('.seo-card');
if (dock && card && 'IntersectionObserver' in window) {
  let past = false;
  let end = false;
  const set = () => dock.classList.toggle('is-on', past && !end);
  new IntersectionObserver(([e]) => {
    past = !e.isIntersecting && e.boundingClientRect.top < 0;
    set();
  }).observe(card);
  const foot = document.querySelector('.site-footer');
  if (foot)
    new IntersectionObserver(([e]) => {
      end = e.isIntersecting;
      set();
    }).observe(foot);
}
