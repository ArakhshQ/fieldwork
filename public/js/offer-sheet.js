// offer-sheet.js: owned by the craft builder; keep the exports.
// Today: openOfferSheet goes straight to the existing checkout routes. Craft replaces it with the
// full sheet (week pass vs. 3-day trial, the dated receipt, focus trap). trialDates and renderReceipt work now.

import { inApp } from './platform.js';

const fmt = (date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** The trial's two dates as the visitor's device sees them: { today: 'Dec 22', charge: 'Dec 25' }. */
export function trialDates(now = new Date()) {
  const start = new Date(now.getTime());
  const charge = new Date(now.getTime());
  charge.setDate(charge.getDate() + 3);
  return { today: fmt(start), charge: fmt(charge) };
}

function line(term, amount, note) {
  const row = document.createElement('div');
  const dt = document.createElement('dt');
  dt.textContent = term;
  const dd = document.createElement('dd');
  dd.textContent = amount;
  const small = document.createElement('dd');
  small.className = 'ds-receipt-note';
  small.textContent = note;
  row.append(dt, dd, small);
  return row;
}

/** The dated receipt shown beside every trial button. Built with textContent only. */
export function renderReceipt(now = new Date()) {
  const { today, charge } = trialDates(now);
  const wrap = document.createElement('div');
  wrap.className = 'ds-receipt-wrap';
  const list = document.createElement('dl');
  list.className = 'ds-receipt';
  list.append(
    line(`Today, ${today}`, '$0.00', '150 AI credits'),
    line(charge, '$19.99', 'then monthly, until you cancel'),
  );
  const foot = document.createElement('p');
  foot.className = 'ds-receipt-foot';
  foot.textContent = 'Cancel anytime from your Billing page. Payments aren’t refunded.';
  wrap.append(list, foot);
  return wrap;
}

/** Offer Pro after a moment of value. Resolves 'trial' | 'week' | 'dismissed'. */
export function openOfferSheet({ from = null, prefer = 'trial', item = null } = {}) {
  void from; void item;
  if (typeof window === 'undefined' || inApp()) return Promise.resolve('dismissed');
  const choice = prefer === 'week' ? 'week' : 'trial';
  if (document.getElementById('view-plans')) window.location.hash = `plans/${choice}`;
  else window.location.href = `/#plans/${choice}`;
  return Promise.resolve(choice);
}
