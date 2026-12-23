// The free trial (supabase/025_trial.sql): a Stripe subscription with 3 free days. While Stripe says
// "trialing", Pro is on with 150 credits of its own; paid months keep their 1,000.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPro, TRIAL } from '../lib/pro.mjs';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const ENV = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', SUPABASE_SECRET_KEY: 'sk' };
const ENDS = new Date(NOW + 2 * 86400000).toISOString();

function fake(subs, used = 0) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ u, init });
    if (u.endsWith('/auth/v1/user')) return json({ id: 'u-1', email: 'new@uni.edu' });
    if (u.includes('/rest/v1/subscriptions')) return json(subs);
    if (u.includes('/rest/v1/pilot_members')) return json([]);
    if (u.includes('/rpc/join_my_school')) return json(null);
    if (u.includes('/rest/v1/ai_usage')) return json([{ action: 'credits', count: used }]);
    if (u.includes('/rpc/consume_trial_credits')) return json([{ allowed: true, remaining: TRIAL.credits - used - 36 }]);
    return json(null);
  };
  return { fetchImpl, calls };
}
const req = { headers: { authorization: 'Bearer jwt' } };
const trialing = { status: 'trialing', plan: 'monthly', current_period_end: ENDS, cancel_at_period_end: false };

test('a trialing subscription is Pro with the trial’s own 150 credits', async () => {
  const { fetchImpl, calls } = fake([trialing], 40);
  const pro = createPro({ env: ENV, fetchImpl, now: () => NOW });
  const who = await pro.identify(req);
  assert.equal(who.kind, 'trial');
  assert.equal(who.plan, 'pro', 'every Pro check holds during the trial');
  assert.deepEqual(who.trial, { cap: 150, endsAt: ENDS, days: 3, cancelled: false });
  assert.deepEqual(await pro.remaining(who), { credits: 110, cap: 150 });
  assert.ok(calls.some((c) => c.u.includes('month=eq.trial')), 'counted apart from paid months');
  assert.equal((await pro.consume(who, 'scout')).ok, true);
  assert.ok(calls.some((c) => c.u.includes('/rpc/consume_trial_credits') && c.init.headers.Authorization === 'Bearer jwt'));
});

test('once Stripe takes the first payment it is a normal subscriber; a cancelled trial says so', async () => {
  const paid = fake([{ ...trialing, status: 'active' }]);
  assert.equal((await createPro({ env: ENV, fetchImpl: paid.fetchImpl, now: () => NOW }).identify(req)).kind, 'subscriber');
  const cancelled = fake([{ ...trialing, cancel_at_period_end: true }]);
  assert.equal((await createPro({ env: ENV, fetchImpl: cancelled.fetchImpl, now: () => NOW }).identify(req)).trial.cancelled, true);
});

test('no automatic trial: a new account without a plan is on Free, and anyone with an old plan is marked', async () => {
  const none = fake([]);
  const who = await createPro({ env: ENV, fetchImpl: none.fetchImpl, now: () => NOW }).identify(req);
  assert.equal(who.plan, 'free');
  assert.equal(who.hadPlan, false);
  const old = fake([{ ...trialing, status: 'canceled', current_period_end: '2026-01-01T00:00:00Z' }]);
  assert.equal((await createPro({ env: ENV, fetchImpl: old.fetchImpl, now: () => NOW }).identify(req)).hadPlan, true);
});

test('the SQL keeps trial credits apart and stops a trial spending paid credits', () => {
  const sql = readFileSync(new URL('../supabase/025_trial.sql', import.meta.url), 'utf8');
  const monthly = sql.slice(sql.indexOf('function public.consume_ai_credits'), sql.indexOf('function public.consume_trial_credits'));
  assert.match(monthly, /s\.status in \('active', 'past_due'\)/, 'trialing no longer gets the monthly 1,000');
  assert.match(sql, /cap integer := 150;/);
  assert.match(sql, /s\.status = 'trialing'/);
  assert.ok(sql.includes("grant execute on function public.refund_trial_credits(uuid, text) to service_role"));
  assert.ok(!/trial_members/.test(sql), 'no table of automatic trials');
});

test('the trial card can open on every page: the app and the standalone pages share one card', () => {
  const read = (f) => readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
  const card = read('trial-offer.js');
  assert.match(read('site.js'), /mountTrialOffer\(\)/, 'pricing, guides and program pages mount it');
  assert.match(read('pro.js'), /scheduleTrialOffer\(/, 'the app schedules the same card');
  assert.match(card, /fieldwork-trial-offer/, 'once per browser, the key the app already used');
  assert.match(card, /inApp\(\)/, 'never in the phone app');
  const sheet = read('offer-sheet.js');
  assert.match(card, /openOfferSheet\(/, 'one window makes every offer');
  assert.match(sheet, /then \$19\.99 a month/, 'the price after the trial is stated');
  assert.match(sheet, /\$6\.99, once/, 'and the week pass beside it');
  assert.match(sheet, /inApp\(\)\) return Promise\.resolve\('dismissed'\)/, 'the window itself never opens in the phone app');
  assert.ok(!/innerHTML|style\s*=/.test(card + sheet), 'text only, no inline styles (CSP)');
  const css = readFileSync(new URL('../public/craft.css', import.meta.url), 'utf8');
  assert.match(css, /dialog\.offer-sheet/, 'styled in craft.css');
});

test('nothing is offered on the first screen: offers wait for a moment of use', () => {
  const read = (f) => readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
  const bar = read('offer.js');
  assert.match(bar, /if \(link\) link\.hidden = true;/, 'the line starts hidden');
  assert.match(bar, /visitScore\(\) >= BAR_SCORE/);
  assert.match(read('trial-offer.js'), /visitScore\(\) >= CARD_SCORE/);
  for (const p of ['index.html', 'pricing.html']) assert.match(readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'), /class="offer-bar"[^>]* hidden>/, p);
});

test('a trial or plan link from another page waits for sign-in to be ready instead of saying accounts are off', async () => {
  const { readFile: read } = await import('node:fs/promises');
  const src = (p) => read(new URL(`../public/js/${p}`, import.meta.url), 'utf8');
  const [billing, profile, store, main] = await Promise.all(['billing.js', 'profile.js', 'store.js', 'main.js'].map(src));
  const start = billing.slice(billing.indexOf('export async function startCheckout'));
  assert.ok(start.indexOf('await whenAccountsSettle()') > 0 && start.indexOf('await whenAccountsSettle()') < start.indexOf('await authHeaders()'), 'asks who is signed in only once that is known');
  const dialog = profile.slice(profile.indexOf('export function signInDialog'));
  assert.ok(dialog.indexOf('!accountsSettled()') > 0 && dialog.indexOf('!accountsSettled()') < dialog.indexOf('Accounts are coming soon'));
  assert.match(store, /finally \{\s*settled = true;\s*settle\(\);/, 'settles even when accounts are off or the sign-in service is down');
  assert.ok(main.indexOf("new Event('fieldwork:config')") < main.indexOf('await initAccounts('), 'the order that made the wait necessary');
});

test('a page opened from the phone app drops the offer line before its links are unwrapped', () => {
  const site = readFileSync(new URL('../public/js/site.js', import.meta.url), 'utf8');
  const drop = site.indexOf("querySelectorAll('.offer-bar, .offer-dock')) n.remove()");
  assert.ok(drop > 0 && drop < site.indexOf('a.replaceWith(...a.childNodes)'));
});
