import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp } from '../server.mjs';
import { createPro } from '../lib/pro.mjs';
import { stripeConfig } from '../lib/stripe.mjs';
import { ensureStripe, publicUrl, PLANS } from '../lib/stripe-setup.mjs';

const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });

/** A small in-memory Stripe account (plus the Supabase table that keeps the webhook secret). */
function fakeStripe({ readily = true } = {}) {
  const db = { products: [], prices: [], portals: [], hooks: [], saved: {} };
  let n = 0;
  const id = (p) => `${p}_${++n}`;
  if (readily) {
    // What another site on the same account already made.
    db.products.push({ id: 'prod_readily', active: true, metadata: { readily_plan: 'plus' } });
    db.portals.push({ id: 'bpc_default', is_default: true, metadata: {} });
    db.hooks.push({ id: 'we_readily', url: 'https://readily.app/hook', metadata: {}, enabled_events: ['*'], status: 'enabled' });
  }
  const writes = [];
  const parse = (body) => Object.fromEntries(new URLSearchParams(body || ''));
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    const method = init.method || 'GET';
    if (u.host.endsWith('supabase.co')) {
      if (method === 'GET') return json(db.saved.test ? [db.saved.test] : []);
      db.saved.test = JSON.parse(init.body);
      return json(null, 201);
    }
    const path = u.pathname.replace('/v1', '');
    const body = parse(init.body);
    if (method !== 'GET') writes.push(`${method} ${path}`);
    const list = (data) => json({ data, has_more: false });
    if (path === '/products' && method === 'GET') return list(db.products);
    if (path === '/products') {
      const p = { id: id('prod'), active: true, name: body.name, description: body.description, metadata: { app: body['metadata[app]'], fieldwork_plan: body['metadata[fieldwork_plan]'] } };
      db.products.push(p);
      return json(p);
    }
    if (path.startsWith('/products/')) {
      const p = db.products.find((x) => x.id === path.split('/').pop());
      if (body.active) p.active = body.active === 'true';
      if (body.name) p.name = body.name;
      if (body.description) p.description = body.description;
      return json(p);
    }
    if (path === '/prices' && method === 'GET') {
      const keys = [...u.searchParams.entries()].filter(([k]) => k.startsWith('lookup_keys')).map(([, v]) => v);
      return list(db.prices.filter((p) => p.active && keys.includes(p.lookup_key)));
    }
    if (path === '/prices') {
      for (const p of db.prices) if (p.lookup_key === body.lookup_key) p.lookup_key = null; // transfer_lookup_key
      const p = {
        id: id('price'),
        active: true,
        product: body.product,
        currency: body.currency,
        unit_amount: Number(body.unit_amount),
        recurring: body['recurring[interval]'] ? { interval: body['recurring[interval]'], interval_count: Number(body['recurring[interval_count]']) } : null,
        lookup_key: body.lookup_key,
        tax_behavior: body.tax_behavior,
      };
      db.prices.push(p);
      return json(p);
    }
    if (path === '/billing_portal/configurations' && method === 'GET') return list(db.portals);
    if (path === '/billing_portal/configurations') {
      const c = { id: id('bpc'), is_default: false, metadata: { app: body['metadata[app]'] }, body };
      db.portals.push(c);
      return json(c);
    }
    if (path.startsWith('/billing_portal/configurations/')) {
      const c = db.portals.find((x) => x.id === path.split('/').pop());
      c.body = body;
      return json(c);
    }
    if (path === '/tax/settings') return json({ status: 'pending' });
    if (path === '/webhook_endpoints' && method === 'GET') return list(db.hooks);
    if (path === '/webhook_endpoints') {
      const h = { id: id('we'), url: body.url, secret: `whsec_${n}abc`, status: 'enabled', metadata: { app: body['metadata[app]'] }, enabled_events: Object.entries(body).filter(([k]) => k.startsWith('enabled_events')).map(([, v]) => v), api_version: body.api_version };
      db.hooks.push(h);
      return json(h);
    }
    if (path.startsWith('/webhook_endpoints/')) {
      const hid = path.split('/').pop();
      const h = db.hooks.find((x) => x.id === hid);
      if (!h) return json({ error: { message: 'No such webhook endpoint' } }, 404);
      if (method === 'DELETE') {
        db.hooks = db.hooks.filter((x) => x !== h);
        return json({ id: hid, deleted: true });
      }
      return json(h);
    }
    throw new Error(`unexpected ${method} ${u}`);
  };
  return { db, fetchImpl, writes };
}

const ENV = { STRIPE_SECRET_KEY: 'sk_test_abc', SITE_URL: 'https://fieldwork.app', SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SECRET_KEY: 's' };
const quiet = () => {};

test('setup makes the products, every price, a portal and a webhook from just the key', async () => {
  const s = fakeStripe();
  const cfg = await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  const mine = s.db.products.find((p) => p.metadata.fieldwork_plan === 'pro');
  assert.ok(mine);
  const diamond = s.db.products.find((p) => p.metadata.fieldwork_plan === 'diamond');
  assert.ok(diamond, 'Diamond is its own product');
  assert.equal(s.db.prices.length, 4);
  for (const plan of PLANS) {
    const p = s.db.prices.find((x) => x.lookup_key === plan.lookup);
    assert.equal(p.unit_amount, plan.amount);
    if (plan.once) assert.equal(p.recurring, null, 'the week pass is one payment, never a subscription');
    else assert.equal(p.recurring.interval_count, plan.every);
    assert.equal(p.product, plan.product === 'diamond' ? diamond.id : mine.id);
    assert.equal(cfg.prices[plan.plan], p.id);
  }
  assert.equal(cfg.status, 'ready');
  assert.equal(cfg.tax, false, 'Stripe Tax not active yet');
  assert.match(cfg.portal, /^bpc_/);
  assert.notEqual(cfg.portal, 'bpc_default');
  assert.equal(s.db.portals.find((c) => c.id === 'bpc_default').body, undefined, 'the default portal (another site’s) is untouched');
  const hook = s.db.hooks.find((h) => h.metadata.app === 'fieldwork');
  assert.equal(hook.url, 'https://fieldwork.app/api/stripe/webhook');
  assert.equal(hook.api_version, '2025-03-31.basil');
  assert.ok(hook.enabled_events.includes('invoice.paid'));
  assert.equal(cfg.webhookSecret, hook.secret);
  assert.equal(s.db.saved.test.secret, hook.secret, 'secret kept for the next start');
  assert.ok(s.db.hooks.some((h) => h.id === 'we_readily'), 'the other site’s webhook stays');
});

test('setup is safe to run on every start: the second run makes nothing new', async () => {
  const s = fakeStripe();
  const first = await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  s.writes.length = 0;
  const again = await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  assert.deepEqual(again.prices, first.prices);
  assert.equal(again.portal, first.portal);
  assert.equal(again.webhookSecret, first.webhookSecret);
  assert.deepEqual(s.writes, [`POST /billing_portal/configurations/${first.portal}`], 'only refreshes its own portal settings');
});

test('a lost secret or a new address replaces Internium’s webhook, never another site’s', async () => {
  const s = fakeStripe();
  await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  delete s.db.saved.test;
  await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  assert.equal(s.db.hooks.filter((h) => h.metadata.app === 'fieldwork').length, 1, 'no duplicate endpoint');
  const moved = { ...ENV, SITE_URL: 'https://getfieldwork.com' };
  const cfg = await ensureStripe(stripeConfig(moved), { env: moved, fetchImpl: s.fetchImpl, log: quiet });
  const ours = s.db.hooks.filter((h) => h.metadata.app === 'fieldwork');
  assert.deepEqual(ours.map((h) => h.url), ['https://getfieldwork.com/api/stripe/webhook']);
  assert.equal(cfg.webhookSecret, ours[0].secret);
  assert.ok(s.db.hooks.some((h) => h.id === 'we_readily'));
});

test('a product made under the old name is renamed in place, not duplicated', async () => {
  const s = fakeStripe();
  const first = await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  const mine = s.db.products.find((p) => p.metadata.fieldwork_plan === 'pro');
  assert.equal(mine.name, 'Internium Pro');
  mine.name = 'Fieldwork Pro';
  s.writes.length = 0;
  const again = await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  assert.equal(s.db.products.filter((p) => p.metadata.fieldwork_plan === 'pro').length, 1);
  assert.equal(mine.name, 'Internium Pro');
  assert.ok(s.writes.includes(`POST /products/${mine.id}`));
  assert.deepEqual(again.prices, first.prices, 'prices stay on the same product');
});

test('a changed price is replaced and keeps its lookup key; prices set by hand win', async () => {
  const s = fakeStripe({ readily: false });
  const first = await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  s.db.prices.find((p) => p.id === first.prices.monthly).unit_amount = 1500;
  const next = await ensureStripe(stripeConfig(ENV), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  assert.notEqual(next.prices.monthly, first.prices.monthly);
  assert.equal(s.db.prices.find((p) => p.id === next.prices.monthly).unit_amount, 1999);
  assert.equal(next.prices.season, first.prices.season);
  const manual = await ensureStripe(stripeConfig({ ...ENV, STRIPE_PRICE_MONTHLY: 'price_mine', STRIPE_WEBHOOK_SECRET: 'whsec_mine' }), { env: ENV, fetchImpl: s.fetchImpl, log: quiet });
  assert.equal(manual.prices.monthly, 'price_mine');
  assert.equal(manual.webhookSecret, 'whsec_mine');
});

test('the webhook address: SITE_URL, else Render’s own address; never plain http', () => {
  assert.equal(publicUrl({ SITE_URL: 'https://fieldwork.app/' }), 'https://fieldwork.app');
  assert.equal(publicUrl({ RENDER_EXTERNAL_URL: 'https://fieldwork-iv9b.onrender.com' }), 'https://fieldwork-iv9b.onrender.com');
  assert.equal(publicUrl({ SITE_URL: 'http://localhost:3000' }), '');
});

test('the server sets Stripe up on start, then opens checkout and accepts signed events', async (t) => {
  const s = fakeStripe();
  const env = { ...ENV, SUPABASE_PUBLISHABLE_KEY: 'pk' };
  const app = createApp({ env, fetchImpl: s.fetchImpl, pro: createPro({ env, fetchImpl: s.fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const origLog = console.log;
  console.log = quiet;
  try {
    await app.stripeReady;
  } finally {
    console.log = origLog;
  }
  const base = `http://127.0.0.1:${app.address().port}`;
  const config = await fetch(base + '/api/config').then((r) => r.json());
  assert.deepEqual(config.pro.checkout, { mode: 'test', plans: ['monthly', 'season', 'week'] });
  const secret = s.db.hooks.find((h) => h.metadata.app === 'fieldwork').secret;
  const body = JSON.stringify({ id: 'evt_1', type: 'charge.refunded', data: { object: {} } });
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
  const r = await fetch(base + '/api/stripe/webhook', { method: 'POST', body, headers: { 'Stripe-Signature': `t=${ts},v1=${sig}` } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).result, 'ignored');
});

test('every page shows the prices Stripe charges', async () => {
  const { readFile } = await import('node:fs/promises');
  const [monthly, season] = PLANS.map((p) => p.amount / 100);
  // Launch offer (until 15 March 2027): the monthly price is 20% off the regular one, which is shown struck through.
  const regular = 24.99;
  assert.equal(Math.round((1 - monthly / regular) * 100), 20);
  assert.ok(season / 4 < monthly, 'the season plan is still the lowest price per month');
  const read = (f) => readFile(new URL(`../public/${f}`, import.meta.url), 'utf8');
  for (const f of ['index.html', 'pricing.html']) {
    const page = await read(f);
    assert.ok(page.includes(`<s class="was">$${regular}</s><strong>$${monthly}</strong><span>a month, 20% off until March 15</span>`), f);
    assert.ok(page.includes(`<strong>$${season}</strong><span>every 4 months, about $${(season / 4).toFixed(2)} a month</span>`), f);
    assert.ok(page.includes('Lowest price'), f);
  }
  assert.ok((await read('index.html')).includes(`"price":"${monthly}"`), 'what search engines read');
  assert.ok((await read('subscriptions.html')).includes(`$${regular} a month, or $${season} every 4 months`));
  assert.ok((await read('js/billing.js')).includes(`'$${season} for 4 months' : '$${monthly} a month'`));
  assert.ok((await read('js/pro.js')).includes(`Get Pro for $${monthly} a month`));
});
