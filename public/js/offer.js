// When Pro may be offered, and the slim offer line. Nothing is offered on the first screen: the line
// comes in after the visitor got something out of the site (moments.js), can be closed, and stays closed
// for the visit. pro.js (the app) and trial-offer.js (the other pages) call hideOffer once the server
// says this visitor can't start a trial (Pro already, or had one before). Never in the phone app.
import { inApp } from './platform.js';
import { onMoment, visitScore } from './moments.js';

const CLOSED = 'fieldwork-offer-closed'; // this visit only
const BAR_SCORE = 2; // one real result, or two small steps (a search, a listing opened, a save…)

let trialOpen = true;
let shown = false;

const bar = () => document.querySelector('.offer-bar');
const extras = () => document.querySelectorAll('.trial-only');
const instead = () => document.querySelectorAll('.no-trial');

/** The phone app sells nothing, and some pages make their own offer. */
export const offersOff = () => inApp() || document.body.hasAttribute('data-no-offer') || new URLSearchParams(location.search).has('app');

/** Can this visitor still start a free trial, as far as we know? */
export const trialAvailable = () => trialOpen && !inApp();

const closed = () => {
  try {
    return !!sessionStorage.getItem(CLOSED);
  } catch {
    return false;
  }
};

function showBar() {
  const link = bar();
  // Program pages on phones have their own dock at the bottom, and Pricing is already the offer.
  if (shown || !link || !trialOpen || offersOff() || closed() || document.querySelector('.seo-dock') || location.pathname === '/pricing') return;
  shown = true;
  const dock = document.createElement('div');
  dock.className = 'offer-dock';
  link.before(dock);
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'offer-close';
  x.textContent = '×';
  x.setAttribute('aria-label', 'Close this offer');
  x.addEventListener('click', () => {
    link.hidden = true;
    dock.remove();
    try {
      sessionStorage.setItem(CLOSED, '1');
    } catch {
      /* storage blocked: closed on this page only */
    }
  });
  dock.append(link, x);
  link.hidden = false;
}

export function mountOffer() {
  const off = inApp() || new URLSearchParams(location.search).has('app');
  const link = bar();
  if (link) link.hidden = true;
  for (const n of extras()) n.hidden = off;
  for (const n of instead()) n.hidden = !off;
  if (off) return;
  const check = () => visitScore() >= BAR_SCORE && showBar();
  onMoment(check);
  // Earned on an earlier page of this visit: wait until they start reading this one.
  if (visitScore() >= BAR_SCORE) window.addEventListener('scroll', check, { once: true, passive: true });
}

export function hideOffer() {
  trialOpen = false;
  const link = bar();
  if (link) link.hidden = true;
  document.querySelector('.offer-dock')?.setAttribute('hidden', '');
  for (const n of extras()) n.hidden = true;
  for (const n of instead()) n.hidden = false;
}
