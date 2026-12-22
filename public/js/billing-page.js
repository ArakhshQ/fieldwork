// The Billing page (#plans/billing): what plan the student has, when it renews or ends, the credits
// left this month, every payment and refund, and the only Cancel subscription button on Internium.
// Changing the card or moving to Diamond opens that one task on Stripe's page and comes back here.
import { $, el, toast, shortDate, externalLink } from './ui.js';
import { accessToken } from './store.js';
import { refreshStatus } from './pro.js';
import { signInDialog } from './profile.js';

const NAMES = { week: 'Pro, one week', monthly: 'Pro, monthly', season: 'Pro, season plan', diamond: 'Diamond' };
const STATUS = { paid: 'Paid', refunded: 'Refunded', part_refunded: 'Part refunded', due: 'Due', unpaid: 'Not paid' };
const REASONS = [
  ['', 'Choose a reason (optional)'],
  ['too_expensive', 'It costs too much'],
  ['unused', 'I don’t use it enough'],
  ['missing_features', 'It’s missing something I need'],
  ['switched_service', 'I’m using something else'],
  ['other', 'Something else'],
];

const money = (cents, currency = 'usd') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase() }).format((Number(cents) || 0) / 100);

async function headers() {
  const token = await accessToken();
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : null;
}

let busy = false;

/** Show the Billing page inside the Plans view, or put the Plans page back. */
export function showBilling(on) {
  const view = $('view-plans');
  const page = $('billing-page');
  if (!view || !page) return;
  view.classList.toggle('on-billing', on);
  page.hidden = !on;
  if (on) load();
}

async function load() {
  const page = $('billing-page');
  const h = await headers();
  if (!h) {
    page.replaceChildren(head(), card([el('p', 'Sign in to see your plan and payments.')]));
    signInDialog({ title: 'Sign in to manage billing' });
    return;
  }
  page.replaceChildren(head(), card([el('p', 'Loading your billing…', 'billing-loading')]));
  let data;
  try {
    const res = await fetch('/api/billing/details', { headers: h });
    data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Billing didn’t load.');
  } catch (e) {
    page.replaceChildren(head(), card([el('p', e.message === 'Failed to fetch' ? 'Couldn’t reach Internium. Check your connection and try again.' : e.message)]));
    return;
  }
  page.replaceChildren(head(), planCard(data), history(data.history || []));
}

function head() {
  const wrap = el('div', null, 'page-head billing-head');
  const back = el('a', '← Plans', 'billing-back');
  back.href = '#plans';
  wrap.append(back, el('h1', 'Billing'), el('p', 'Your plan, your credits and every payment.'));
  return wrap;
}

function card(children, cls = '') {
  const c = el('section', null, `billing-card ${cls}`.trim());
  c.append(...children);
  return c;
}

function planCard(data) {
  const p = data.plan;
  const rows = [];
  if (!p) {
    rows.push(el('h2', 'You’re on Free'), el('p', 'Search, saving and tracking are free for good. Pro adds the AI that does the applying work with you.', 'billing-sub'));
    const go = el('a', 'See Pro', 'button');
    go.href = '#plans';
    rows.push(actions([go]));
    if (data.credits) rows.push(credits(data.credits));
    return card(rows, 'billing-plan');
  }
  if (p.pass) {
    // One payment, no renewal: nothing to cancel or change.
    const top = el('div', null, 'billing-plan-top');
    top.append(el('h2', 'Internium Pro, one week'), el('span', 'Active', 'billing-pill on'));
    rows.push(top, el('p', `One payment of ${money(p.amount, p.currency)}. Pro until ${p.periodEnd ? shortDate(p.periodEnd) : 'the end of the week'}, then you’re on Free. It doesn’t renew, so there’s nothing to cancel.`, 'billing-renew'));
    if (data.credits) rows.push(credits(data.credits, true));
    const go = el('a', 'See monthly plans', 'button ghost');
    go.href = '#plans';
    rows.push(actions([go]));
    return card(rows, 'billing-plan');
  }
  const name = NAMES[p.plan] || 'Pro';
  const short = p.plan === 'diamond' ? 'Diamond' : 'Pro';
  const top = el('div', null, 'billing-plan-top');
  top.append(el('h2', `Internium ${name}`), el('span', p.cancelAtPeriodEnd ? 'Cancelled' : p.status === 'past_due' ? 'Payment due' : p.status === 'trialing' ? 'Free trial' : 'Active', `billing-pill ${p.cancelAtPeriodEnd ? 'off' : 'on'}`));
  rows.push(top);
  const when = p.periodEnd ? shortDate(p.periodEnd) : '';
  const per = p.plan === 'season' ? 'every 4 months' : 'a month';
  const trial = p.status === 'trialing';
  rows.push(
    el(
      'p',
      p.cancelAtPeriodEnd
        ? trial
          ? `Your free trial is cancelled and you won’t be charged. You keep ${short} until ${when}, then you’re on Free.`
          : `Your plan won’t renew. You keep everything in ${short} until ${when}, then you’re on Free.`
        : trial
          ? `Free until ${when}. Then ${money(p.amount, p.currency)} ${per}, charged to your card, unless you cancel before then.`
          : `Renews on ${when} for ${money(p.amount, p.currency)}${p.amount ? ` (${per})` : ''}.`,
      'billing-renew',
    ),
  );
  if (p.card?.last4) rows.push(el('p', `Paying with ${cap(p.card.brand)} ending ${p.card.last4}.`, 'billing-sub'));
  if (data.credits) rows.push(credits(data.credits));

  const buttons = [];
  if (data.canChangeCard) buttons.push(button('Change payment card', 'ghost', () => portal('card')));
  if (p.plan !== 'diamond' && !p.cancelAtPeriodEnd) buttons.push(button('Move up to Diamond', 'ghost', () => portal('plan')));
  if (p.cancelAtPeriodEnd) buttons.push(button('Keep my plan', '', () => resume(short, when)));
  rows.push(actions(buttons));
  if (!p.cancelAtPeriodEnd) rows.push(cancelZone(short, when, trial));
  return card(rows, 'billing-plan');
}

function credits(c, pass = false) {
  const box = el('div', null, 'billing-credits');
  const left = Math.max(0, Number(c.left) || 0);
  const capN = Math.max(1, Number(c.cap) || 1);
  const line = el('p');
  line.append(el('strong', `${left.toLocaleString()} of ${capN.toLocaleString()}`), document.createTextNode(c.kind === 'pilot' ? ' pilot credits left.' : c.kind === 'trial' ? ' free trial credits left.' : pass ? ' AI credits left in your week.' : ' AI credits left this month.'));
  const bar = el('div', null, 'billing-meter');
  const fill = el('span');
  fill.style.setProperty('--fill', `${Math.round((left / capN) * 100)}%`);
  bar.append(fill);
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', `${left} of ${capN} credits left`);
  box.append(line, bar);
  if (c.kind !== 'pilot' && !pass) box.append(el('p', 'Credits refill on the 1st of every month. Local Scout is counted separately and doesn’t use them.', 'billing-sub'));
  return box;
}

function cancelZone(name, when, trial = false) {
  const zone = el('div', null, 'billing-cancel');
  const open = button('Cancel subscription', 'danger ghost', () => {
    open.hidden = true;
    form.hidden = false;
    select.focus();
  });
  const form = el('div', null, 'billing-cancel-form');
  form.hidden = true;
  form.append(
    el('h3', 'Cancel your subscription?'),
    el('p', trial ? `You won’t be charged. ${name} stays on until your trial ends on ${when}, then you’re on Free. Your saved work stays.` : `You won’t be charged again. ${name} stays on until ${when}, then you’re on Free. Your saved work stays. Payments aren’t refunded.`),
  );
  const select = el('select');
  select.setAttribute('aria-label', 'Why are you cancelling? (optional)');
  for (const [v, t] of REASONS) {
    const o = el('option', t);
    o.value = v;
    select.append(o);
  }
  const yes = button('Cancel subscription', 'danger', () => cancel(select.value, yes));
  const no = button('Keep my plan', 'ghost', () => {
    form.hidden = true;
    open.hidden = false;
  });
  form.append(select, actions([yes, no]));
  zone.append(open, form);
  return zone;
}

function history(items) {
  const sec = card([el('h2', 'Payment history')], 'billing-history');
  if (!items.length) {
    sec.append(el('p', 'No payments yet.', 'billing-sub'));
    return sec;
  }
  const table = el('table');
  const thead = el('thead');
  const hr = el('tr');
  for (const t of ['Date', 'What', 'Amount', 'Status', '']) hr.append(el('th', t));
  thead.append(hr);
  const body = el('tbody');
  for (const x of items) {
    const tr = el('tr');
    const what = el('td');
    what.append(el('span', x.description));
    if (x.period?.start && x.period?.end) what.append(el('small', `${shortDate(x.period.start)} – ${shortDate(x.period.end)}`));
    const status = el('td');
    status.append(el('span', STATUS[x.status] || x.status, `billing-status ${x.status}`));
    if (x.refunded) status.append(el('small', `${money(x.refunded, x.currency)} back${x.refundedOn ? ` on ${shortDate(x.refundedOn)}` : ''}`));
    const links = el('td', null, 'billing-links');
    if (x.receipt) links.append(externalLink('Receipt', x.receipt));
    if (x.pdf) links.append(externalLink('Invoice PDF', x.pdf));
    tr.append(el('td', x.date ? shortDate(x.date) : ''), what, el('td', money(x.amount, x.currency)), status, links);
    body.append(tr);
  }
  table.append(thead, body);
  const scroll = el('div', null, 'billing-table');
  scroll.append(table);
  sec.append(scroll);
  return sec;
}

function button(text, kind, onClick) {
  const b = el('button', text, `button ${kind}`.trim());
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function actions(buttons) {
  const a = el('div', null, 'form-actions');
  a.append(...buttons);
  return a;
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : 'Card');

async function send(path, body, btn) {
  if (busy) return null;
  const h = await headers();
  if (!h) return signInDialog({ title: 'Sign in to manage billing' }), null;
  busy = true;
  if (btn) btn.disabled = true;
  try {
    const res = await fetch(path, { method: 'POST', headers: h, body: JSON.stringify(body || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'That didn’t work. Try again in a minute.');
    return data;
  } catch (e) {
    toast(e.message === 'Failed to fetch' ? 'Couldn’t reach Internium. Check your connection and try again.' : e.message);
    return null;
  } finally {
    busy = false;
    if (btn) btn.disabled = false;
  }
}

async function cancel(reason, btn) {
  const done = await send('/api/billing/cancel', { reason }, btn);
  if (!done) return;
  toast(`Cancelled. You keep your plan until ${shortDate(done.periodEnd)}.`);
  await refreshStatus();
  load();
}

async function resume(name, when) {
  const done = await send('/api/billing/resume', {});
  if (!done) return;
  toast(`${name} will renew on ${when}.`);
  await refreshStatus();
  load();
}

async function portal(flow) {
  const done = await send('/api/billing/portal', { flow });
  if (done?.url) location.assign(done.url);
}
