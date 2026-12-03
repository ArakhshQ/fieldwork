// Shared bits for the standalone pages (pricing, schools, policies): the logo mark,
// the credit calculator where there is one, and the monthly/season switch on pricing.
import { mountBrandMarks } from './brand.js';
import { mountSpotlight, mountTilt } from './motion.js';
import { mountCreditCalc } from './credit-calc.js';

mountBrandMarks();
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
