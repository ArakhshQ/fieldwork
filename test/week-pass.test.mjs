// The week pass: one payment of $6.99 for 7 days of Pro. It must never renew, it is saved only once
// Stripe says it's paid, and its smaller allowance keeps one week's AI cost under its price.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';
import { createPro } from '../lib/pro.mjs';
import { createScoutLimits } from '../lib/scout-limits.mjs';
import { stripeConfig, handleEvent, passRow, publicBilling, WEEK } from '../lib/stripe.mjs';
import { ensurePortal, PLANS } from '../lib/stripe-setup.mjs';

const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
const USER = '11111111-1111-1111-1111-111111111111';
const ENV = {
  STRIPE_SECRET_KEY: 'sk_test_abc123',
  STRIPE_PRICE_MONTHLY: 'price_month1',
  STRIPE_PRICE_WEEK: 'price_week1',
  STRIPE_WEBHOOK_SECRET: 'whsec_test',
  STRIPE_AUTO_SETUP: 'off',
  STRIPE_TEST_EMAILS: 'sam@uni.edu',
  SUPABASE_URL: 'https://p.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'pk',
  SUPABASE_SECRET_KEY: 'sb_secret',
};
const CREATED = 1798000000; // seconds
const SESSION = { id: 'cs_test_w1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', created: CREATED, customer: 'cus_9', client_reference_id: USER, metadata: { app: 'fieldwork', plan: 'week', user_id: USER } };
const PASS = { subscription_id: 'pass_cs_test_w1', customer_id: 'cus_9', status: 'active', plan: 'week', current_period_end: '2099-01-08T00:00:00.000Z', cancel_at_period_end: true };

async function site(t, { rows = [], session = SESSION, credits = 0 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer good' ? json({ id: USER, email: 'sam@uni.edu' }) : json({}, 401);
    if (u.includes('/rest/v1/subscriptions')) return init.method === 'POST' ? json(null, 201) : json(rows);
    if (u.includes('/rest/v1/pilot_members')) return json([]);
    if (u.includes('/rest/v1/rpc/join_my_school')) return json({});
    if (u.includes('/rest/v1/ai_usage')) return json([{ action: 'credits', count: credits }]);
    if (u === 'https://api.stripe.com/v1/customers') return json({ id: 'cus_new' });
    if (u.startsWith('https://api.stripe.com/v1/customers/')) return json({ id: u.split('/').pop(), invoice_settings: {} });
    if (u === 'https://api.stripe.com/v1/checkout/sessions') return json({ url: 'https://checkout.stripe.com/c/pay/cs_test_w1' });
    if (u.startsWith('https://api.stripe.com/v1/checkout/sessions/')) return json(session);
    if (u.startsWith('https://api.stripe.com/v1/invoices?')) return json({ data: [] });
    if (u.startsWith('https://api.stripe.com/v1/charges?')) return json({ data: [] });
    throw new Error(u);
  };
  const app = createApp({ env: ENV, fetchImpl, pro: createPro({ env: ENV, fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const auth = { Authorization: 'Bearer good', 'Content-Type': 'application/json' };
  return { calls, fetchImpl, get: (p) => fetch(base + p, { headers: auth }), post: (p, body = {}) => fetch(base + p, { method: 'POST', headers: auth, body: JSON.stringify(body) }) };
}

test('checkout for the week pass is a single payment: no subscription, nothing that can renew', async (t) => {
  const s = await site(t);
  const r = await s.post('/api/billing/checkout', { plan: 'week' });
  assert.equal(r.status, 200);
  const body = decodeURIComponent(s.calls.find((c) => c.url === 'https://api.stripe.com/v1/checkout/sessions').init.body).replaceAll('+', ' ');
  assert.ok(body.includes('mode=payment'));
  assert.ok(!body.includes('subscription_data') && !body.includes('mode=subscription'), 'never a subscription');
  assert.ok(body.includes('line_items[0][price]=price_week1'));
  assert.ok(body.includes('metadata[plan]=week') && body.includes(`metadata[user_id]=${USER}`) && body.includes('metadata[app]=fieldwork'));
  assert.ok(body.includes('invoice_creation[enabled]=true'), 'a receipt and an invoice');
  assert.ok(body.includes('It’s one payment and doesn’t renew. Payments aren’t refunded.'), 'the box they tick says so');
  assert.equal((await s.post('/api/billing/checkout', { plan: 'week', trial: true })).status, 400, 'no trial on the pass');
  assert.deepEqual(publicBilling(stripeConfig(ENV)).plans, ['monthly', 'week']);
});

test('the pass is saved from the session read fresh from Stripe, only once it is paid, for exactly 7 days', async (t) => {
  const cfg = stripeConfig(ENV);
  const row = passRow(SESSION, cfg);
  assert.equal(row.subscription_id, 'pass_cs_test_w1');
  assert.equal(row.plan, 'week');
  assert.equal(row.status, 'active');
  assert.equal(row.cancel_at_period_end, true);
  assert.equal(Date.parse(row.current_period_end) - CREATED * 1000, 7 * 86400000);
  assert.deepEqual(passRow(SESSION, cfg).current_period_end, row.current_period_end, 'the same session always gives the same week');
  assert.equal(passRow({ ...SESSION, payment_status: 'unpaid' }, cfg), null);
  assert.equal(passRow({ ...SESSION, metadata: { app: 'fieldwork', plan: 'monthly', user_id: USER } }, cfg), null);
  assert.equal(passRow({ ...SESSION, metadata: { app: 'readily', plan: 'week', user_id: USER } }, cfg), null);
  assert.equal(passRow({ ...SESSION, client_reference_id: 'x', metadata: { app: 'fieldwork', plan: 'week' } }, cfg), null);

  // The event only says a session finished; what is saved comes from Stripe.
  const s = await site(t);
  const event = { type: 'checkout.session.completed', data: { object: { id: 'cs_test_w1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', metadata: { app: 'fieldwork', plan: 'week' } } } };
  assert.equal(await handleEvent(event, { cfg, env: ENV, fetchImpl: s.fetchImpl }), 'saved');
  const saved = JSON.parse(s.calls.find((c) => c.url.includes('/rest/v1/subscriptions') && c.init.method === 'POST').init.body);
  assert.equal(saved.subscription_id, 'pass_cs_test_w1');
  const unpaid = await site(t, { session: { ...SESSION, payment_status: 'unpaid' } });
  assert.equal(await handleEvent(event, { cfg, env: ENV, fetchImpl: unpaid.fetchImpl }), 'ignored', 'a payment still processing is not a pass yet');
  assert.ok(!unpaid.calls.some((c) => c.url.includes('/rest/v1/subscriptions') && c.init.method === 'POST'));
  assert.equal(await handleEvent({ type: 'checkout.session.completed', data: { object: { ...event.data.object, metadata: { app: 'readily' } } } }, { cfg, env: ENV, fetchImpl: s.fetchImpl }), 'not_ours');
  assert.equal(await handleEvent({ type: 'checkout.session.async_payment_succeeded', data: { object: event.data.object } }, { cfg, env: ENV, fetchImpl: s.fetchImpl }), 'saved', 'a delayed payment counts once it clears');
});

test('with a pass: no second purchase, nothing to cancel, the Billing page says when it ends', async (t) => {
  const s = await site(t, { rows: [PASS], credits: 120 });
  const again = await s.post('/api/billing/checkout', { plan: 'monthly' });
  assert.equal(again.status, 409);
  assert.match((await again.json()).error, /week of Pro runs until January 8/);
  const cancel = await s.post('/api/billing/cancel', {});
  assert.equal(cancel.status, 409);
  assert.match((await cancel.json()).error, /ends by itself/);
  assert.equal((await s.post('/api/billing/portal', { flow: 'plan' })).status, 409);
  assert.ok(!s.calls.some((c) => c.url.includes('/v1/subscriptions/')), 'never asks Stripe for a subscription that doesn’t exist');
  const details = await (await s.get('/api/billing/details')).json();
  assert.equal(details.plan.plan, 'week');
  assert.equal(details.plan.pass, true);
  assert.equal(details.plan.amount, 699);
  assert.equal(details.plan.periodEnd, PASS.current_period_end);
  assert.deepEqual(details.credits, { left: 180, cap: 300, kind: 'subscriber' });
  const status = await (await s.get('/api/pro/status')).json();
  assert.equal(status.plan, 'pro');
  assert.deepEqual(status.pass, { endsAt: PASS.current_period_end, credits: WEEK.credits, scouts: WEEK.scouts });
});

test('the pass spends its own 300 credits and 3 Local Scout searches, never a month’s 1,000', async () => {
  const consumed = [];
  const fetchImpl = (used) => async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/auth/v1/user')) return json({ id: USER });
    if (u.includes('/rest/v1/subscriptions')) return json([PASS]);
    if (u.includes('/rest/v1/pilot_members')) return json([]);
    if (u.includes('/rest/v1/ai_usage')) return json([{ action: 'credits', count: used }]);
    if (u.includes('/rpc/consume_ai_credits')) return consumed.push(u), json([{ allowed: true, remaining: 1000 - used - 25 }]);
    return json(null);
  };
  const req = { headers: { authorization: 'Bearer jwt' } };
  const fresh = createPro({ env: ENV, fetchImpl: fetchImpl(0) });
  const who = await fresh.identify(req);
  assert.equal(who.kind, 'subscriber');
  assert.ok(who.pass);
  assert.deepEqual(await fresh.remaining(who), { credits: 300, cap: 300 });
  assert.equal((await fresh.consume(who, 'application')).ok, true);
  assert.equal(consumed.length, 1);
  const spent = createPro({ env: ENV, fetchImpl: fetchImpl(290) });
  const r = await spent.consume(await spent.identify(req), 'application');
  assert.deepEqual(r, { ok: false, reason: 'limit', cap: 300 });
  assert.equal(consumed.length, 1, 'refused before the database is asked');

  const limits = createScoutLimits({ env: {}, clock: () => Date.parse('2099-01-02T00:00:00Z') });
  const pass = { kind: 'subscriber', id: USER, plan: 'pro', pass: { endsAt: PASS.current_period_end, scouts: 3 } };
  for (let i = 0; i < 3; i++) assert.equal((await limits.claim(pass)).ok, true);
  const fourth = await limits.claim(pass);
  assert.equal(fourth.ok, false);
  assert.equal(fourth.per, 'pass');
  assert.equal((await limits.status(pass)).left, 0);
});

test('a plan bought on top of a pass wins, and the portal never offers the one-time price', async () => {
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.endsWith('/auth/v1/user')) return json({ id: USER });
    if (u.includes('/rest/v1/subscriptions')) return json([PASS, { ...PASS, subscription_id: 'sub_1', plan: 'monthly', cancel_at_period_end: false }]);
    return json([]);
  };
  const who = await createPro({ env: ENV, fetchImpl }).identify({ headers: { authorization: 'Bearer jwt' } });
  assert.equal(who.pass, undefined);
  const week = PLANS.find((p) => p.plan === 'week');
  assert.ok(week.once && week.amount === 699);
  let portal = null;
  await ensurePortal({ key: 'sk_test_1' }, { product: 'prod_1', prices: { monthly: 'price_month1', week: 'price_week1' }, site: 'https://internium.app' }, async (url, init = {}) => {
    if (String(url).includes('/billing_portal/configurations?')) return json({ data: [], has_more: false });
    portal = decodeURIComponent(init.body || '');
    return json({ id: 'bpc_1' });
  });
  assert.ok(portal.includes('price_month1') && !portal.includes('price_week1'));
});
