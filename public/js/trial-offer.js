// When the offer window (offer-sheet.js) may open by itself: once per browser, and only after the
// visitor got real use out of the site this visit (a result, or several steps; see moments.js).
// It works on every page of the website: the app (index.html, through pro.js) and the standalone pages
// (pricing, about, program and REU pages, guides, through site.js). Never in the phone app: store rules
// (no prices or buy buttons there). The window states the price: free for 3 days, then $19.99 a month.
import { inApp } from './platform.js';
import { hideOffer, offersOff } from './offer.js';
import { onMoment, visitScore } from './moments.js';
import { openOfferSheet } from './offer-sheet.js';

const OFFER_KEY = 'fieldwork-trial-offer';
const CARD_SCORE = 4; // one real result, or four small steps
let timer = null;
let armed = false;

const seen = () => {
  try {
    return !!localStorage.getItem(OFFER_KEY);
  } catch {
    return true; // storage blocked: better no window than one on every page
  }
};

const blocked = () => inApp() || offersOff();
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');

/** Open the offer once this visit has earned it, if `eligible()` still says yes then. */
export function scheduleTrialOffer(eligible) {
  if (armed || blocked() || seen() || !eligible()) return;
  armed = true;
  const fire = () => {
    timer = null;
    if (seen() || !eligible()) return; // they've since got Pro, or seen it in another tab
    // Another window is open (a listing, sign-in), or they're typing: wait, then show it.
    if (document.querySelector('dialog[open]') || typing()) {
      timer = setTimeout(fire, 4000);
      return;
    }
    openOfferSheet({ from: 'moment', prefer: 'trial' });
  };
  onMoment(() => {
    if (!timer && !seen() && visitScore() >= CARD_SCORE) timer = setTimeout(fire, 2500);
  });
}

/**
 * The standalone pages: ask the server whether this visitor can have the trial. If not, hide the trial
 * line; if so, the offer may open once this visit has earned it.
 */
export async function mountTrialOffer() {
  if (blocked()) return;
  const headers = {};
  try {
    const code = localStorage.getItem('fieldwork-pro-code');
    if (code) headers['X-Pro-Code'] = code;
    // A signed-in student: the app's Supabase session. If its token has run out, leave the offer to the
    // app (which refreshes it), so a Pro student is never offered a trial by mistake.
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!/^sb-.+-auth-token$/.test(key)) continue;
      const s = JSON.parse(localStorage.getItem(key) || 'null');
      if (!s?.access_token) continue;
      if (!(s.expires_at * 1000 > Date.now() + 60000)) return hideOffer();
      headers.Authorization = `Bearer ${s.access_token}`;
    }
  } catch {
    return;
  }
  try {
    const [config, status] = await Promise.all([
      fetch('/api/config').then((r) => r.json()),
      fetch('/api/pro/status', { headers }).then((r) => r.json()),
    ]);
    const open = !!config?.pro?.checkout && status?.trialOffer === true && !['pro', 'preview'].includes(status.plan) && !status.trial;
    if (!open) hideOffer();
    else scheduleTrialOffer(() => true);
  } catch {
    /* offline or the server is busy: no offer this time */
  }
}
