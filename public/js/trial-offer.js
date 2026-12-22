// The free-trial offer: a golden card that invites a visitor to try Pro for 3 days.
//
// It can appear on any page of the website: the app (index.html, through pro.js) and every standalone
// page (pricing, about, program and REU pages, guides, through site.js). Each browser sees it once
// (OFFER_KEY), about 20 seconds after its first page this visit, wherever the visitor is by then.
// Never in the phone app: store rules (no prices or buy buttons there).
import { inApp } from './platform.js';
import { el } from './ui.js';
import { hideOffer } from './offer.js';

const OFFER_KEY = 'fieldwork-trial-offer';
const CLOCK_KEY = 'fieldwork-trial-clock'; // when this visit's first page opened (this tab)
const WAIT = 20000;
const TRIAL_DAYS = 3;
let timer = null;

const seen = () => {
  try {
    return !!localStorage.getItem(OFFER_KEY);
  } catch {
    return true; // storage blocked: better no card than one on every page
  }
};

/** How long until the 20 seconds since the visit's first page are up (at least a few seconds on a new page). */
function delay(now = Date.now()) {
  let first = now;
  try {
    first = Number(sessionStorage.getItem(CLOCK_KEY)) || now;
    sessionStorage.setItem(CLOCK_KEY, String(first));
  } catch {
    /* no session storage: count from this page */
  }
  return Math.min(WAIT, Math.max(4000, WAIT - (now - first)));
}

// The résumé check makes its own offer, beside the result: no second one on top of it.
const blocked = () => inApp() || document.body.hasAttribute('data-no-offer') || new URLSearchParams(location.search).has('app');

/**
 * Show the card once the visitor has had time to look around, if `eligible()` still says yes then.
 * `href` is where "Start free trial" goes: '#plans/trial' inside the app, '/#plans/trial' elsewhere.
 */
export function scheduleTrialOffer(eligible, href = '/#plans/trial') {
  if (timer || blocked() || seen() || !eligible()) return;
  const fire = () => {
    timer = null;
    if (seen() || !eligible()) return; // they've since got Pro, or seen it in another tab
    // Another window is open (sign-in, a search tip): wait until it's closed, then show the card.
    if (document.querySelector('dialog[open]')) {
      timer = setTimeout(fire, 4000);
      return;
    }
    try {
      localStorage.setItem(OFFER_KEY, '1');
    } catch {
      return;
    }
    openTrialCard(href);
  };
  timer = setTimeout(fire, delay());
}

/**
 * The standalone pages: ask the server whether this visitor can have the trial. If not, hide the trial
 * line at the top; if so, schedule the card (once per browser).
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
    else if (!seen()) scheduleTrialOffer(() => true, '/#plans/trial');
  } catch {
    /* offline or the server is busy: no card this time */
  }
}

const monthDay = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** The golden card itself. Built with textContent only; styled in style.css (.trial-card). */
export function openTrialCard(href = '/#plans/trial', now = Date.now()) {
  document.querySelector('dialog.trial-card')?.remove();
  const ends = monthDay(new Date(now + TRIAL_DAYS * 86400000));
  const dialog = el('dialog', null, 'trial-card');
  dialog.setAttribute('aria-labelledby', 'trial-card-title');
  dialog.setAttribute('aria-describedby', 'trial-card-lead');

  const close = el('button', '×', 'trial-card-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');

  const badge = el('p', 'Internium Pro · Free trial', 'trial-card-badge');
  const title = el('h2', `Try Pro free for ${TRIAL_DAYS} days`);
  title.id = 'trial-card-title';

  const price = el('p', null, 'trial-card-price');
  price.append(el('strong', '$0'), el('span', 'today'));
  const lead = el('p', 'Then $19.99 a month. Cancel anytime before the trial ends and pay nothing.', 'trial-card-lead');
  lead.id = 'trial-card-lead';

  const list = el('ul', null, 'trial-card-list');
  for (const item of ['Applications done with AI', 'Answers for application forms', 'A résumé for each listing', 'Emails to professors', 'Interview practice']) {
    list.append(el('li', item));
  }

  const steps = el('ol', null, 'trial-card-steps');
  for (const [when, what] of [
    ['Today', 'Add a card. Nothing is charged.'],
    [ends, 'Your trial ends. Cancel before then on the Billing page and pay nothing.'],
    ['After', '$19.99 a month, with 1,000 AI credits each month.'],
  ]) {
    const li = el('li');
    li.append(el('b', when), el('span', what));
    steps.append(li);
  }

  const go = el('a', 'Start free trial', 'trial-card-go');
  go.href = href;
  const later = el('button', 'Not now', 'trial-card-later');
  later.type = 'button';
  const actions = el('div', null, 'trial-card-actions');
  actions.append(go, later);

  const fine = el('p', 'One free trial per account, with 150 AI credits. Card needed to start.', 'trial-card-fine');

  const face = el('div', null, 'trial-card-face');
  face.append(close, badge, title, price, lead, list, steps, actions, fine);
  dialog.append(face);
  document.body.append(dialog);

  const shut = () => dialog.close();
  for (const b of [close, later, go]) b.addEventListener('click', shut);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) shut(); // the backdrop
  });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  go.focus();
  return dialog;
}
