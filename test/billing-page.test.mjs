// The Billing page (#plans/billing): plan, renewal, credits, payment history, and cancelling only here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server.mjs';
import { createPro } from '../lib/pro.mjs';
import { ensurePortal } from '../lib/stripe-setup.mjs';

const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
const USER = '11111111-1111-1111-1111-111111111111';
const ENV = {
  STRIPE_SECRET_KEY: 'sk_test_abc123',
  STRIPE_PRICE_MONTHLY: 'price_month1',
  STRIPE_PRICE_SEASON: 'price_season1',
  STRIPE_WEBHOOK_SECRET: 'whsec_test',
  STRIPE_AUTO_SETUP: 'off',
  STRIPE_TEST_EMAILS: 'sam@uni.edu',
  SUPABASE_URL: 'https://p.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'pk',
  SUPABASE_SECRET_KEY: 'sb_secret',
};
const END = 1800000000; // seconds
const ROW = { subscription_id: 'sub_123', customer_id: 'cus_9', status: 'active', plan: 'monthly', current_period_end: new Date(END * 1000).toISOString(), cancel_at_period_end: false };
const sub = (over = {}) => ({
  id: 'sub_123',
  object: 'subscription',
  customer: 'cus_9',
  status: 'active',
  cancel_at_period_end: false,
  metadata: { app: 'fieldwork', user_id: USER, plan: 'monthly' },
  items: { data: [{ price: { id: 'price_month1', unit_amount: 1999, currency: 'usd' }, current_period_end: END }] },
  default_payment_method: { card: { brand: 'visa', last4: '4242' } },
  ...over,
});
const INVOICES = {
  data: [
    {
      id: 'in_1',
      status: 'paid',
      amount_paid: 1999,
      amount_due: 1999,
      currency: 'usd',
      created: 1765000000,
      status_transitions: { paid_at: 1765000100 },
      parent: { subscription_details: { subscription: 'sub_123' } },
      lines: { data: [{ description: '1 × Internium Pro', pricing: { price_details: { price: 'price_month1' } }, period: { start: 1765000000, end: 1767600000 } }] },
      payments: { data: [{ payment: { type: 'payment_intent', payment_intent: 'pi_1' } }] },
      hosted_invoice_url: 'https://invoice.stripe.com/i/1',
      invoice_pdf: 'https://pay.stripe.com/invoice/1/pdf',
    },
    // Readily's invoice on the same Stripe account: never shown.
    {
      id: 'in_readily',
      status: 'paid',
      amount_paid: 900,
      currency: 'usd',
      created: 1765000200,
      parent: { subscription_details: { subscription: 'sub_readily' } },
      lines: { data: [{ description: 'Readily', pricing: { price_details: { price: 'price_readily' } } }] },
    },
    { id: 'in_draft', status: 'draft', amount_due: 1999, currency: 'usd', created: 1765000300, parent: { subscription_details: { subscription: 'sub_123' } }, lines: { data: [] } },
  ],
};
const CHARGES = { data: [{ id: 'ch_1', payment_intent: 'pi_1', amount: 1999, amount_refunded: 1999, receipt_url: 'https://pay.stripe.com/receipts/1', refunds: { data: [{ status: 'succeeded', created: 1765100000 }] } }] };

async function server(t, { rows = [ROW], subscription = sub(), credits = 260 } = {}) {
  const calls = [];
  let current = subscription;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer good' ? json({ id: USER, email: 'sam@uni.edu' }) : json({}, 401);
    if (u.includes('/rest/v1/subscriptions')) return init.method === 'POST' ? json(null, 201) : json(rows);
    if (u.includes('/rest/v1/pilot_members')) return json([]);
    if (u.includes('/rest/v1/rpc/join_my_school')) return json({});
    if (u.includes('/rest/v1/ai_usage')) return json([{ action: 'credits', count: credits }]);
    if (u.startsWith('https://api.stripe.com/v1/subscriptions/sub_123')) {
      if (init.method === 'POST') {
        const p = new URLSearchParams(init.body);
        current = { ...current, cancel_at_period_end: p.get('cancel_at_period_end') === 'true' };
      }
      return json(current);
    }
    if (u.startsWith('https://api.stripe.com/v1/invoices?')) return json(INVOICES);
    if (u.startsWith('https://api.stripe.com/v1/charges?')) return json(CHARGES);
    if (u.startsWith('https://api.stripe.com/v1/billing_portal/sessions')) return json({ url: 'https://billing.stripe.com/p/session/test_1' });
    throw new Error(u);
  };
  const app = createApp({ env: ENV, fetchImpl, pro: createPro({ env: ENV, fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const auth = { Authorization: 'Bearer good', 'Content-Type': 'application/json' };
  return {
    calls,
    get: (p, headers = auth) => fetch(base + p, { headers }),
    post: (p, body = {}, headers = auth) => fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) }),
  };
}

test('billing details: plan, renewal, card, credits left and only Internium’s payments with refunds', async (t) => {
  const s = await server(t);
  assert.equal((await s.get('/api/billing/details', {})).status, 401);
  const res = await s.get('/api/billing/details');
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual(d.plan, { plan: 'monthly', status: 'active', amount: 1999, currency: 'usd', periodEnd: new Date(END * 1000).toISOString(), cancelAtPeriodEnd: false, card: { brand: 'visa', last4: '4242' } });
  assert.deepEqual(d.credits, { left: 740, cap: 1000, kind: 'subscriber' });
  assert.equal(d.history.length, 1, 'Readily’s invoice and the draft are left out');
  const [h] = d.history;
  assert.equal(h.description, 'Internium Pro, monthly');
  assert.equal(h.amount, 1999);
  assert.equal(h.status, 'refunded');
  assert.equal(h.refunded, 1999);
  assert.equal(h.refundedOn, new Date(1765100000 * 1000).toISOString());
  assert.equal(h.receipt, 'https://pay.stripe.com/receipts/1');
  assert.equal(h.pdf, 'https://pay.stripe.com/invoice/1/pdf');
  assert.ok(s.calls.some((c) => c.url.includes('/invoices?customer=cus_9')));
});

test('billing details: someone who never paid sees Free and no history', async (t) => {
  const s = await server(t, { rows: [] });
  const d = await (await s.get('/api/billing/details')).json();
  assert.equal(d.plan, null);
  assert.deepEqual(d.history, []);
  assert.equal(d.canChangeCard, false);
  assert.ok(!s.calls.some((c) => c.url.includes('api.stripe.com')), 'no Stripe calls without a Stripe customer');
});

test('cancel: at the end of the paid period, saved at once, and can be undone', async (t) => {
  const s = await server(t);
  assert.equal((await s.post('/api/billing/cancel', {}, {})).status, 401);
  const res = await s.post('/api/billing/cancel', { reason: 'too_expensive' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { cancelAtPeriodEnd: true, periodEnd: new Date(END * 1000).toISOString() });
  const update = s.calls.find((c) => c.url.endsWith('/subscriptions/sub_123') && c.init.method === 'POST');
  const body = new URLSearchParams(update.init.body);
  assert.equal(body.get('cancel_at_period_end'), 'true', 'never cancelled straight away');
  assert.equal(body.get('cancellation_details[feedback]'), 'too_expensive');
  const saved = s.calls.find((c) => c.url.includes('/rest/v1/subscriptions?on_conflict=subscription_id'));
  assert.equal(JSON.parse(saved.init.body).cancel_at_period_end, true);

  const back = await s.post('/api/billing/resume');
  assert.equal((await back.json()).cancelAtPeriodEnd, false);
});

test('cancel: nothing to cancel, or someone else’s subscription, is refused', async (t) => {
  const none = await server(t, { rows: [] });
  assert.equal((await none.post('/api/billing/cancel')).status, 404);
  const other = await server(t, { subscription: sub({ metadata: { app: 'fieldwork', user_id: '22222222-2222-2222-2222-222222222222' } }) });
  assert.equal((await other.post('/api/billing/cancel')).status, 404);
  assert.ok(!other.calls.some((c) => c.init.method === 'POST' && c.url.includes('api.stripe.com/v1/subscriptions')));
  const readily = await server(t, { subscription: sub({ metadata: {}, items: { data: [{ price: { id: 'price_readily' } }] } }) });
  assert.equal((await readily.post('/api/billing/cancel')).status, 404);
});

test('Stripe’s page opens only for one task (card or plan) and comes back to Billing', async (t) => {
  const s = await server(t);
  const card = await s.post('/api/billing/portal', { flow: 'card' });
  assert.equal((await card.json()).url, 'https://billing.stripe.com/p/session/test_1');
  let body = new URLSearchParams(s.calls.at(-1).init.body);
  assert.equal(body.get('flow_data[type]'), 'payment_method_update');
  assert.match(body.get('flow_data[after_completion][redirect][return_url]'), /\/#plans\/billing$/);
  await s.post('/api/billing/portal', { flow: 'plan' });
  body = new URLSearchParams(s.calls.at(-1).init.body);
  assert.equal(body.get('flow_data[type]'), 'subscription_update');
  assert.equal(body.get('flow_data[subscription_update][subscription]'), 'sub_123');
  assert.equal((await s.post('/api/billing/portal', { flow: 'cancel' })).status, 400);
});

test('Internium’s portal settings switch Stripe’s cancel button off', async () => {
  let sent;
  const fetchImpl = async (url, init = {}) => {
    if (String(url).includes('/billing_portal/configurations?')) return new Response(JSON.stringify({ data: [], has_more: false }), { status: 200 });
    sent = new URLSearchParams(init.body);
    return new Response(JSON.stringify({ id: 'bpc_1' }), { status: 200 });
  };
  await ensurePortal({ key: 'sk_test_1' }, { product: 'prod_1', prices: { monthly: 'price_month1' }, site: 'https://internium.app' }, fetchImpl);
  assert.equal(sent.get('features[subscription_cancel][enabled]'), 'false');
  assert.equal(sent.get('default_return_url'), 'https://internium.app/#plans/billing');
});

test('Manage billing opens Internium’s Billing page, not Stripe', () => {
  const js = readFileSync(new URL('../public/js/billing.js', import.meta.url), 'utf8');
  assert.match(js, /location\.hash = '#plans\/billing'/);
  assert.match(js, /showBilling\(sub === 'billing'\)/);
  const page = readFileSync(new URL('../public/js/billing-page.js', import.meta.url), 'utf8');
  assert.match(page, /\/api\/billing\/details/);
  assert.match(page, /\/api\/billing\/cancel/);
  assert.doesNotMatch(page, /innerHTML/);
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="billing-page"/);
});
