// The free-trial line at the top of the page: Pro free for 3 days. It shows to every visitor who can
// still start a trial; pro.js (the app) and trial-offer.js (the other pages) hide it once the server
// says this visitor can't (Pro already, or a trial had before). Never in the phone app (it sells nothing).
import { inApp } from './platform.js';

const bars = () => document.querySelectorAll('.offer-bar, .trial-only');
const instead = () => document.querySelectorAll('.no-trial');

export function mountOffer() {
  const off = inApp() || new URLSearchParams(location.search).has('app');
  for (const bar of bars()) bar.hidden = off;
  for (const n of instead()) n.hidden = !off;
}

export function hideOffer() {
  for (const bar of bars()) bar.hidden = true;
  for (const n of instead()) n.hidden = false;
}
