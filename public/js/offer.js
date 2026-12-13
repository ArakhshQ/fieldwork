// The launch offer line at the top of the page. It starts hidden and shows only while the offer
// runs, and never in the phone app (the app sells nothing).
import { inApp } from './platform.js';

export function mountOffer() {
  for (const bar of document.querySelectorAll('.offer-bar[data-until]')) {
    const open = Date.now() < Date.parse(`${bar.dataset.until}T08:00:00Z`);
    bar.hidden = !open || inApp() || new URLSearchParams(location.search).has('app');
  }
}
