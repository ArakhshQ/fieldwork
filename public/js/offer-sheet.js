// The one window that offers Pro: two honest choices side by side (a week once, or three free days
// then monthly), with the dates and amounts written out. Opened by a button that asks for it, or by
// trial-offer.js after the visitor got real use out of the site. Continue goes to #plans/week,
// #plans/trial or #plans/monthly, which run the checkout. Never in the phone app (store rules).
// Built with textContent only; styled in craft.css (dialog.offer-sheet).
import { inApp } from './platform.js';
import { trialAvailable } from './offer.js';
import { noteTool } from './visit.js';

export const OFFER_KEY = 'fieldwork-trial-offer'; // this browser has seen the offer: it never opens by itself again

const fmt = (date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** The trial's two dates as the visitor's device sees them: { today: 'Dec 22', charge: 'Dec 25' }. */
export function trialDates(now = new Date()) {
  const start = new Date(now.getTime());
  const charge = new Date(now.getTime());
  charge.setDate(charge.getDate() + 3);
  return { today: fmt(start), charge: fmt(charge) };
}

const make = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};

function line(term, amount, note) {
  const row = make('div');
  row.append(make('dt', term), make('dd', amount), make('dd', note, 'ds-receipt-note'));
  return row;
}

/** The dated receipt shown beside every trial button. Built with textContent only. */
export function renderReceipt(now = new Date()) {
  const { today, charge } = trialDates(now);
  const wrap = make('div', null, 'ds-receipt-wrap');
  const list = make('dl', null, 'ds-receipt');
  list.append(
    line(`Today, ${today}`, '$0.00', '150 AI credits'),
    line(charge, '$19.99', 'then monthly, until you cancel'),
  );
  wrap.append(list, make('p', 'Cancel anytime from your Billing page. Payments aren’t refunded.', 'ds-receipt-foot'));
  return wrap;
}

function option({ value, name, price, note, extra, checked }) {
  const label = make('label', null, 'os-option');
  const input = make('input');
  input.type = 'radio';
  input.name = 'offer-choice';
  input.value = value;
  input.checked = checked;
  const text = make('span', null, 'os-text');
  const top = make('span', null, 'os-top');
  top.append(make('strong', name), make('span', price, 'os-price'));
  text.append(top, make('span', note, 'os-note'));
  label.append(input, make('span', null, 'os-dot'), text);
  const box = make('div', null, 'os-choice');
  box.append(label);
  if (extra) box.append(extra);
  return box;
}

function go(choice) {
  const hash = `plans/${choice}`;
  if (!document.getElementById('view-plans')) window.location.href = `/#${hash}`;
  else if (window.location.hash === `#${hash}`) window.dispatchEvent(new Event('hashchange'));
  else window.location.hash = hash;
}

/** Offer Pro after a moment of value. Resolves 'trial' | 'week' | 'monthly' | 'dismissed'. */
export function openOfferSheet({ from = null, prefer = 'trial', item = null } = {}) {
  if (typeof window === 'undefined' || inApp()) return Promise.resolve('dismissed');
  document.querySelector('dialog.offer-sheet')?.remove();
  try {
    localStorage.setItem(OFFER_KEY, '1');
  } catch {
    /* storage blocked */
  }
  const trial = trialAvailable();
  const dialog = make('dialog', null, 'offer-sheet');
  dialog.setAttribute('aria-labelledby', 'offer-sheet-title');
  dialog.tabIndex = -1;

  const close = make('button', '×', 'close os-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');

  const head = make('header', null, 'os-head');
  const seal = make('span', null, 'ds-seal');
  seal.setAttribute('aria-hidden', 'true');
  const words = make('div');
  const title = make('h2', 'Get help applying.');
  title.id = 'offer-sheet-title';
  const about = typeof item?.title === 'string' && item.title.trim();
  words.append(make('p', 'Internium Pro', 'os-eyebrow'), title);
  head.append(seal, words);
  const lead = make('p', about ? `For “${about.length > 70 ? `${about.slice(0, 68).trim()}…` : about}” and everything else on your list.` : 'Pro reads the listing, fills out the form, fits your résumé to it and drafts the email. You check everything before it’s sent.', 'os-lead');

  const set = make('fieldset', null, 'os-options');
  set.append(make('legend', 'Choose how to start', 'visually-hidden'));
  const week = option({
    value: 'week',
    name: '7 days of Pro',
    price: '$6.99, once',
    note: 'About $1 a day. Every Pro tool, 300 credits, 3 Local Scout searches. It ends by itself; there’s nothing to cancel.',
    checked: prefer === 'week',
  });
  const monthly = trial
    ? option({ value: 'trial', name: '3 days free', price: 'then $19.99 a month', note: 'Every Pro tool. A card is needed to start.', extra: renderReceipt(), checked: prefer !== 'week' })
    : option({ value: 'monthly', name: 'Pro, monthly', price: '$19.99 a month', note: 'Every Pro tool, 1,000 AI credits each month. Cancel anytime.', checked: prefer !== 'week' });
  set.append(...(prefer === 'week' ? [week, monthly] : [monthly, week]));

  const next = make('button', 'Continue to secure checkout', 'button large block os-go');
  next.type = 'button';
  const later = make('button', 'Not now', 'button quiet block os-later');
  later.type = 'button';
  const fine = make('p', 'Secure checkout by Stripe. Payments aren’t refunded. ', 'os-fine');
  const terms = make('a', 'Terms');
  terms.href = '/subscriptions';
  fine.append(terms);

  dialog.append(close, head, lead, set, next, later, fine);
  document.body.append(dialog);
  noteTool(`Offer opened: ${from || 'button'}`);

  return new Promise((resolve) => {
    let result = 'dismissed';
    const shut = () => dialog.close();
    close.addEventListener('click', shut);
    later.addEventListener('click', shut);
    dialog.addEventListener('click', (e) => e.target === dialog && shut()); // the backdrop
    next.addEventListener('click', () => {
      result = set.querySelector('input:checked')?.value || 'week';
      noteTool(`Offer: continued with ${result}`);
      shut();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (result !== 'dismissed') go(result);
      resolve(result);
    });
    dialog.showModal();
    dialog.focus(); // no control lights up until they use the keyboard
  });
}
