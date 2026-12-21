import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp } from '../server.mjs';
import { createPro } from '../lib/pro.mjs';
import { stripeConfig, publicBilling, billingReady, formEncode, verifyStripeSignature, subscriptionRow, handleEvent, siteOrigin, isOurs, STRIPE_VERSION, SMALL_BUSINESS_FOOTER } from '../lib/stripe.mjs';
import { ensureStripe, ensureWebhook, publicUrl, PLANS } from '../lib/stripe-setup.mjs';

const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
const USER = '11111111-1111-1111-1111-111111111111';
const ENV = {
  STRIPE_SECRET_KEY: 'sk_test_abc123',
  STRIPE_PRICE_MONTHLY: 'price_month1',
  STRIPE_PRICE_SEASON: 'price_season1',
  STRIPE_WEBHOOK_SECRET: 'whsec_test',
  STRIPE_AUTO_SETUP: 'off',
  STRIPE_TEST_EMAILS: 'Sam@uni.edu',
  SUPABASE_URL: 'https://p.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'pk',
  SUPABASE_SECRET_KEY: 'sb_secret',
};
const SUB = {
  id: 'sub_123',
  object: 'subscription',
  customer: 'cus_9',
  status: 'active',
  cancel_at_period_end: false,
  metadata: { user_id: USER, plan: 'season' },
  items: { data: [{ price: { id: 'price_season1' }, current_period_end: 1800000000 }] },
};

test('billing config needs only a real secret key; prices may come later', () => {
  assert.equal(stripeConfig({}), null);
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: 'pk_test_1' }), null);
  const bare = stripeConfig({ STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_PRICE_MONTHLY: 'prod_1' });
  assert.deepEqual(bare.prices, {}, 'not a price id');
  assert.equal(billingReady(bare), false);
  assert.equal(publicBilling(bare), null, 'checkout stays shut until setup finds the prices');
  assert.equal(bare.auto, true);
  assert.equal(bare.tax, null, 'ask Stripe');
  const cfg = stripeConfig(ENV);
  assert.equal(cfg.mode, 'test');
  assert.deepEqual(cfg.prices, { monthly: 'price_month1', season: 'price_season1' });
  assert.deepEqual(publicBilling(cfg), { mode: 'test', plans: ['monthly', 'season'] });
  assert.deepEqual(cfg.testers, ['sam@uni.edu']);
  const live = stripeConfig({ ...ENV, STRIPE_SECRET_KEY: 'rk_live_x9', STRIPE_SMALL_BUSINESS: 'on', STRIPE_AUTOMATIC_TAX: 'off' });
  assert.equal(live.mode, 'live');
  assert.deepEqual(live.testers, [], 'no tester list in live mode');
  assert.equal(live.footer, SMALL_BUSINESS_FOOTER);
  assert.equal(live.tax, false);
  assert.deepEqual(stripeConfig({ STRIPE_SECRET_KEY: 'sk_test_1', ADMIN_EMAILS: 'me@x.com' }).testers, ['me@x.com'], 'admins can test');
  assert.equal(publicBilling(null), null);
});

test('form encoding matches Stripe’s nested style', () => {
  const body = formEncode({ mode: 'subscription', line_items: [{ price: 'price_1', quantity: 1 }], subscription_data: { metadata: { user_id: 'u' } }, skip: undefined });
  assert.equal(decodeURIComponent(body), 'mode=subscription&line_items[0][price]=price_1&line_items[0][quantity]=1&subscription_data[metadata][user_id]=u');
});

test('webhook signatures are checked against the raw body and time', () => {
  const body = '{"id":"evt_1"}';
  const t = 1795000000;
  const v1 = createHmac('sha256', 'whsec_test').update(`${t}.${body}`).digest('hex');
  const header = `t=${t},v1=${v1},v0=abc`;
  assert.equal(verifyStripeSignature(body, header, 'whsec_test', { now: t * 1000 }), true);
  assert.equal(verifyStripeSignature(body + ' ', header, 'whsec_test', { now: t * 1000 }), false, 'tampered');
  assert.equal(verifyStripeSignature(body, header, 'whsec_other', { now: t * 1000 }), false, 'wrong secret');
  assert.equal(verifyStripeSignature(body, header, 'whsec_test', { now: (t + 301) * 1000 }), false, 'too old');
  assert.equal(verifyStripeSignature(body, `t=${t},v1=00`, 'whsec_test', { now: t * 1000 }), false);
  assert.equal(verifyStripeSignature(body, header, '', { now: t * 1000 }), false);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=bad,v1=${v1}`, 'whsec_test', { now: t * 1000 }), true, 'any v1 may match');
});

test('subscriptions become rows from the item’s billing period', () => {
  const row = subscriptionRow(SUB, stripeConfig(ENV));
  assert.equal(row.subscription_id, 'sub_123');
  assert.equal(row.plan, 'season');
  assert.equal(row.customer_id, 'cus_9');
  assert.equal(row.current_period_end, new Date(1800000000 * 1000).toISOString());
  assert.equal(subscriptionRow({ ...SUB, metadata: {} }, stripeConfig(ENV)), null, 'no student');
  assert.equal(subscriptionRow({ ...SUB, metadata: {} }, stripeConfig(ENV), USER).user_id, USER, 'from checkout');
});

test('events re-read the subscription from Stripe with a pinned version, then save it', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith('https://api.stripe.com/v1/subscriptions/sub_123')) return json({ ...SUB, status: 'past_due' });
    if (String(url).includes('/rest/v1/subscriptions')) return json(null, 201);
    throw new Error(url);
  };
  const cfg = stripeConfig(ENV);
  assert.equal(await handleEvent({ type: 'customer.subscription.updated', data: { object: { object: 'subscription', id: 'sub_123', status: 'active' } } }, { cfg, env: ENV, fetchImpl }), 'saved');
  assert.equal(calls[0].init.headers['Stripe-Version'], STRIPE_VERSION);
  assert.equal(JSON.parse(calls[1].init.body).status, 'past_due', 'fresh state, not the event’s');
  assert.equal(await handleEvent({ type: 'invoice.paid', data: { object: { object: 'invoice', parent: { subscription_details: { subscription: 'sub_123' } } } } }, { cfg, env: ENV, fetchImpl }), 'saved');
  assert.equal(await handleEvent({ type: 'charge.refunded', data: { object: {} } }, { cfg, env: ENV, fetchImpl }), 'ignored');
  assert.equal(await handleEvent({ type: 'invoice.paid', data: { object: { subscription: '../x' } } }, { cfg, env: ENV, fetchImpl }), 'ignored');
});

test('another site on the same Stripe account: its subscriptions are left alone', async () => {
  const cfg = stripeConfig(ENV);
  const other = { ...SUB, id: 'sub_456', metadata: { user_id: USER }, items: { data: [{ price: { id: 'price_readily' } }] } };
  assert.equal(isOurs(SUB, cfg), true);
  assert.equal(isOurs(other, cfg), false);
  assert.equal(isOurs({ ...other, metadata: { app: 'fieldwork' } }, cfg), true);
  const saves = [];
  const fetchImpl = async (url, init = {}) => {
    if (String(url).includes('/v1/subscriptions/sub_456')) return json(other);
    if (String(url).includes('/rest/v1/subscriptions')) saves.push(url);
    return json(null, 201);
  };
  assert.equal(await handleEvent({ type: 'invoice.paid', data: { object: { object: 'invoice', subscription: 'sub_456' } } }, { cfg, env: ENV, fetchImpl }), 'not_ours');
  assert.equal(await handleEvent({ type: 'checkout.session.completed', data: { object: { object: 'checkout.session', metadata: { app: 'readily' }, subscription: 'sub_456' } } }, { cfg, env: ENV, fetchImpl }), 'not_ours');
  assert.equal(saves.length, 0);
});

test('return links use SITE_URL or the request’s own host', () => {
  assert.equal(siteOrigin({ SITE_URL: 'https://fieldwork.app/' }, { headers: {} }), 'https://fieldwork.app');
  assert.equal(siteOrigin({}, { headers: { host: 'x.onrender.com', 'x-forwarded-proto': 'https' } }), 'https://x.onrender.com');
  assert.equal(siteOrigin({}, { headers: { host: 'evil.com/<script>' } }), '');
});

async function billingServer(t, { rows = [], stripeReply, env = ENV, checkoutFails = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer good' ? json({ id: USER, email: 'sam@uni.edu' }) : json({}, 401);
    if (u.includes('/rest/v1/subscriptions')) return init.method === 'POST' ? json(null, 201) : json(rows);
    if (u.includes('/rest/v1/rpc/join_my_school')) return json({});
    if (u === 'https://api.stripe.com/v1/customers') return json({ id: 'cus_new' });
    if (u.startsWith('https://api.stripe.com/v1/customers/cus_gone')) return json({ error: { message: 'No such customer' } }, 404);
    if (u.startsWith('https://api.stripe.com/v1/customers/')) return json({ id: u.split('/').pop(), invoice_settings: {} });
    if (u.startsWith('https://api.stripe.com/v1/checkout/sessions')) {
      const fail = checkoutFails.shift();
      return fail ? json({ error: { message: fail } }, 400) : json(stripeReply || { url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    }
    if (u.startsWith('https://api.stripe.com/v1/billing_portal/sessions')) return json({ url: 'https://billing.stripe.com/p/session/test_1' });
    if (u.startsWith('https://api.stripe.com/v1/subscriptions/')) return json(SUB);
    throw new Error(u);
  };
  const app = createApp({ env, fetchImpl, pro: createPro({ env, fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  return { base: `http://127.0.0.1:${app.address().port}`, calls };
}
const post = (base, p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('a new API key never trips over idempotency keys the old key used', async () => {
  const { keyTag } = await import('../lib/stripe.mjs');
  const { ensureProduct } = await import('../lib/stripe-setup.mjs');
  const keys = [];
  const fetchImpl = async (url, init = {}) => {
    if (init.headers?.['Idempotency-Key']) keys.push(init.headers['Idempotency-Key']);
    if (String(url).includes('/products?')) return new Response(JSON.stringify({ data: [], has_more: false }), { status: 200 });
    return new Response(JSON.stringify({ id: 'prod_1' }), { status: 200 });
  };
  await ensureProduct({ key: 'rk_live_one' }, fetchImpl);
  await ensureProduct({ key: 'rk_live_two' }, fetchImpl);
  assert.notEqual(keyTag({ key: 'rk_live_one' }), keyTag({ key: 'rk_live_two' }));
  assert.equal(keys.length, 2);
  assert.notEqual(keys[0], keys[1]);
  assert.ok(!keys[0].includes('rk_live'), 'the key itself is never sent as part of an idempotency key');
});

test('checkout: signed-in students only, one Pro at a time, returns Stripe’s page', async (t) => {
  const { base, calls } = await billingServer(t);
  assert.equal((await post(base, '/api/billing/checkout', { plan: 'monthly' })).status, 401);
  assert.equal((await post(base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good', Origin: 'https://evil.com' })).status, 403);
  assert.equal((await post(base, '/api/billing/checkout', { plan: 'yearly' }, { Authorization: 'Bearer good' })).status, 400);
  const ok = await post(base, '/api/billing/checkout', { plan: 'season' }, { Authorization: 'Bearer good' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).url, 'https://checkout.stripe.com/c/pay/cs_test_1');
  const sent = calls.find((c) => c.url.includes('/checkout/sessions'));
  const body = decodeURIComponent(sent.init.body);
  assert.match(body, /line_items\[0\]\[price\]=price_season1/);
  assert.match(body, new RegExp(`subscription_data\\[metadata\\]\\[user_id\\]=${USER}`));
  assert.match(body, /customer=cus_new/);
  assert.match(body, /subscription_data\[metadata\]\[app\]=fieldwork/);
  const made = calls.find((c) => c.url === 'https://api.stripe.com/v1/customers');
  assert.match(decodeURIComponent(made.init.body), /metadata\[app\]=fieldwork/);
  assert.match(body, /success_url=http:\/\/127\.0\.0\.1:\d+\/#plans\/thanks/);
  assert.match(sent.init.headers['Idempotency-Key'], /^checkout-/);
});

test('test mode: only tester accounts can check out; a gone customer is replaced', async (t) => {
  const shut = await billingServer(t, { env: { ...ENV, STRIPE_TEST_EMAILS: 'someone@else.com' } });
  const r = await post(shut.base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good' });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, 'test_mode');
  const moved = await billingServer(t, { rows: [{ status: 'canceled', customer_id: 'cus_gone' }], env: { ...ENV, STRIPE_SMALL_BUSINESS: 'on' } });
  assert.equal((await post(moved.base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good' })).status, 200);
  const made = moved.calls.find((c) => c.url === 'https://api.stripe.com/v1/customers');
  assert.match(decodeURIComponent(made.init.body), /invoice_settings\[footer\]=Gemäß § 19 UStG/);
});

test('checkout refuses a second Pro and a non-Stripe redirect; portal needs a past customer', async (t) => {
  const active = await billingServer(t, { rows: [{ status: 'active', customer_id: 'cus_9', current_period_end: '2099-01-01T00:00:00Z' }] });
  const dup = await post(active.base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good' });
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).code, 'already_pro');
  const portal = await post(active.base, '/api/billing/portal', {}, { Authorization: 'Bearer good' });
  assert.equal((await portal.json()).url, 'https://billing.stripe.com/p/session/test_1');
  const me = await fetch(active.base + '/api/billing/me', { headers: { Authorization: 'Bearer good' } }).then((r) => r.json());
  assert.equal(me.active, true);
  assert.equal(me.canManage, true);

  const fresh = await billingServer(t, { stripeReply: { url: 'https://evil.example/pay' } });
  assert.equal((await post(fresh.base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good' })).status, 502);
  assert.equal((await post(fresh.base, '/api/billing/portal', {}, { Authorization: 'Bearer good' })).status, 404);
});

test('webhook route: bad signatures rejected, good ones saved', async (t) => {
  const { base, calls } = await billingServer(t);
  const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { object: 'checkout.session', subscription: 'sub_123', client_reference_id: USER } } });
  assert.equal((await fetch(base + '/api/stripe/webhook', { method: 'POST', body, headers: { 'Stripe-Signature': 't=1,v1=00' } })).status, 400);
  const t0 = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', 'whsec_test').update(`${t0}.${body}`).digest('hex');
  const ok = await fetch(base + '/api/stripe/webhook', { method: 'POST', body, headers: { 'Stripe-Signature': `t=${t0},v1=${v1}` } });
  assert.equal(ok.status, 200);
  const saved = calls.find((c) => c.url.includes('/rest/v1/subscriptions?on_conflict=subscription_id'));
  assert.equal(JSON.parse(saved.init.body).subscription_id, 'sub_123');
});

test('old checkout address moves to /pricing; unknown pages get a 404 page', async (t) => {
  const { base } = await billingServer(t);
  const r = await fetch(base + '/upgrade', { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/pricing');
  const nf = await fetch(base + '/no-such-page');
  assert.equal(nf.status, 404);
  assert.match(nf.headers.get('content-type'), /text\/html/);
  assert.equal((await fetch(base + '/api/nope')).status, 404);
});

test('robots.txt and sitemap.xml list the public pages on this site', async (t) => {
  const { base } = await billingServer(t);
  const robots = await fetch(base + '/robots.txt').then((r) => r.text());
  assert.match(robots, /Disallow: \/api\//);
  assert.match(robots, /Sitemap: http:\/\/127\.0\.0\.1:\d+\/sitemap\.xml/);
  const map = await fetch(base + '/sitemap.xml').then((r) => r.text());
  assert.match(map, /<loc>http:\/\/127\.0\.0\.1:\d+\/pricing<\/loc>/);
});

test('checkout: the student agrees to no refunds and an immediate start, in a box they must tick', async (t) => {
  const { base, calls } = await billingServer(t);
  assert.equal((await post(base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good' })).status, 200);
  const body = decodeURIComponent(calls.find((c) => c.url.includes('/checkout/sessions')).init.body).replaceAll('+', ' ');
  assert.ok(body.includes('consent_collection[terms_of_service]=required'));
  assert.ok(body.includes(`terms_of_service_acceptance][message]=I agree to Internium’s [Terms](${base}/terms)`));
  assert.ok(body.includes('I want Pro to start now. Payments aren’t refunded.'));
});

test('checkout: before a Terms URL is saved in Stripe, it still opens, without the box', async (t) => {
  const { base, calls } = await billingServer(t, { checkoutFails: ['You cannot collect consent to your terms of service unless a URL is set in the Stripe Dashboard.'] });
  const r = await post(base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good' });
  assert.equal(r.status, 200);
  const tries = calls.filter((c) => c.url.includes('/checkout/sessions'));
  assert.equal(tries.length, 2);
  assert.doesNotMatch(decodeURIComponent(tries[1].init.body), /consent_collection/);
  assert.notEqual(tries[0].init.headers['Idempotency-Key'], tries[1].init.headers['Idempotency-Key']);
  // Any other refusal isn't retried.
  const other = await billingServer(t, { checkoutFails: ['No such price'] });
  assert.notEqual((await post(other.base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good' })).status, 200);
  assert.equal(other.calls.filter((c) => c.url.includes('/checkout/sessions')).length, 1);
});

test('checkout: the free trial is 3 days on the monthly plan, card taken, and only for a first plan', async (t) => {
  const { base, calls } = await billingServer(t);
  assert.equal((await post(base, '/api/billing/checkout', { plan: 'monthly', trial: true }, { Authorization: 'Bearer good' })).status, 200);
  const body = decodeURIComponent(calls.find((c) => c.url.includes('/checkout/sessions')).init.body).replaceAll('+', ' ');
  assert.ok(body.includes('subscription_data[trial_period_days]=3'));
  assert.ok(body.includes('subscription_data[trial_settings][end_behavior][missing_payment_method]=cancel'), 'no card at the end: cancelled, not billed');
  assert.ok(body.includes('payment_method_collection=always'), 'the card is taken now');
  assert.ok(body.includes('subscription_data[metadata][trial]=3d'));
  assert.ok(body.includes('Pro is free for 3 days, then my card is charged each month until I cancel.'), 'the box says what happens after the trial');

  // Without trial: true, nothing about a trial is sent.
  const plain = await billingServer(t);
  await post(plain.base, '/api/billing/checkout', { plan: 'monthly' }, { Authorization: 'Bearer good' });
  assert.doesNotMatch(decodeURIComponent(plain.calls.find((c) => c.url.includes('/checkout/sessions')).init.body), /trial/);

  // Only with the monthly plan, and never twice: anyone with an earlier plan (even a cancelled trial) pays from day one.
  assert.equal((await post(base, '/api/billing/checkout', { plan: 'season', trial: true }, { Authorization: 'Bearer good' })).status, 400);
  const before = await billingServer(t, { rows: [{ subscription_id: 'sub_old', customer_id: 'cus_1', status: 'canceled', plan: 'monthly', current_period_end: '2026-01-01T00:00:00Z' }] });
  const again = await post(before.base, '/api/billing/checkout', { plan: 'monthly', trial: true }, { Authorization: 'Bearer good' });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).code, 'trial_used');
  assert.ok(!before.calls.some((c) => c.url.includes('/checkout/sessions')));
});
