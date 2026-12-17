// Shared bits for the standalone pages (pricing, schools, policies): the logo mark,
// the credit calculator where there is one, and the monthly/season switch on pricing.
import { mountBrandMarks } from './brand.js';
import { mountSpotlight, mountTilt } from './motion.js';
import { mountCreditCalc } from './credit-calc.js';
import { mountOffer } from './offer.js';
import { countVisit } from './visit.js';

mountBrandMarks();
mountOffer();
countVisit();
mountSpotlight();
mountTilt();
mountCreditCalc(document.getElementById('credit-calc'));

// Pricing: switch between monthly and season prices; the buttons follow.
const toggle = document.querySelector('[data-cycle-toggle]');
if (toggle) {
  const set = (cycle) => {
    document.body.dataset.cycle = cycle;
    for (const b of toggle.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.cycle === cycle));
    const cta = document.getElementById('pro-cta');
    if (cta) cta.href = `/#plans/${cycle}`;
  };
  for (const b of toggle.querySelectorAll('button')) b.addEventListener('click', () => set(b.dataset.cycle));
  set('monthly');
}

// Opened from the phone app (…?app=1): show just the page, with no way on to pricing or checkout,
// because the app stores don't allow apps to point to purchases outside them.
if (new URLSearchParams(location.search).has('app')) {
  document.documentElement.classList.add('from-app');
  for (const a of document.querySelectorAll('a[href^="/pricing"], a[href^="/subscriptions"], a[href^="/#plans"]')) a.replaceWith(...a.childNodes);
  for (const a of document.querySelectorAll('a[href="/"]')) a.removeAttribute('href');
}
