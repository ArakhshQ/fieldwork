// Stripe billing for Pro: Checkout for new subscriptions, the Customer Portal for card and plan
// changes (cancelling is only on Internium's Billing page), and a signed webhook that keeps public.subscriptions in step with Stripe.
// No SDK: plain HTTPS calls with form-encoded bodies, as Stripe's API expects.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const API = 'https://api.stripe.com/v1';
// Pinned so the shapes below never change under us (periods live on subscription items).
export const STRIPE_VERSION = '2025-03-31.basil';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRICE = /^price_[A-Za-z0-9]+$/;

export const APP = 'fieldwork';
const KEY = /^(sk|rk)_(test|live)_[A-Za-z0-9]+$/;
const flag = (v) => {
  const x = String(v ?? '').trim().toLowerCase();
  return ['on', 'true', '1', 'yes'].includes(x) ? true : ['off', 'false', '0', 'no'].includes(x) ? false : null;
};
const emails = (v) =>
  String(v || '')
    .toLowerCase()
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));
export const SMALL_BUSINESS_FOOTER = 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet. (Small business: no VAT charged under § 19 UStG.)';

/**
 * Billing settings, or null when there's no Stripe key. Only STRIPE_SECRET_KEY is required:
 * lib/stripe-setup.mjs creates the product, prices, webhook and portal on start and fills them in
 * here. Any STRIPE_PRICE_*, STRIPE_WEBHOOK_SECRET or STRIPE_PORTAL_CONFIG set by hand wins.
 */
export function stripeConfig(env) {
  const key = String(env.STRIPE_SECRET_KEY || '').trim();
  if (!KEY.test(key)) return null;
  const prices = {};
  for (const [plan, name] of [['monthly', 'STRIPE_PRICE_MONTHLY'], ['season', 'STRIPE_PRICE_SEASON'], ['diamond', 'STRIPE_PRICE_DIAMOND'], ['week', 'STRIPE_PRICE_WEEK']]) {
    const id = String(env[name] || '').trim();
    if (PRICE.test(id)) prices[plan] = id;
  }
  const whsec = String(env.STRIPE_WEBHOOK_SECRET || '').trim();
  const portal = String(env.STRIPE_PORTAL_CONFIG || '').trim();
  const mode = key.includes('_live_') ? 'live' : 'test';
  return {
    key,
    mode,
    prices,
    tax: flag(env.STRIPE_AUTOMATIC_TAX), // null: setup asks Stripe whether Stripe Tax is on
    webhookSecret: /^whsec_[A-Za-z0-9]+$/.test(whsec) ? whsec : '',
    portal: /^bpc_[A-Za-z0-9]+$/.test(portal) ? portal : '',
    footer: String(env.STRIPE_INVOICE_FOOTER || '').trim() || (flag(env.STRIPE_SMALL_BUSINESS) ? SMALL_BUSINESS_FOOTER : ''),
    // In test mode a test card would give real Pro credits, so only these accounts may check out.
    testers: mode === 'test' ? emails(env.STRIPE_TEST_EMAILS || env.ADMIN_EMAILS) : [],
    auto: flag(env.STRIPE_AUTO_SETUP) !== false,
    status: 'starting',
  };
}

/** Checkout can open once the monthly price is known (set by hand, or found by setup). */
export const billingReady = (cfg) => !!cfg?.prices?.monthly;

/** What the browser may know: whether checkout is on, and which plans exist. */
// Diamond is offered only once the database gives Diamond its credits (supabase/022_diamond.sql).
export const publicBilling = (cfg) => (billingReady(cfg) ? { mode: cfg.mode, plans: Object.keys(cfg.prices).filter((p) => p !== 'diamond' || cfg.diamondReady) } : null);

/** Stripe's form encoding: nested objects and arrays as a[b][0]=c. */
export function formEncode(obj, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => out.push(typeof item === 'object' ? formEncode(item, `${key}[${i}]`) : `${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(item)}`));
    else if (typeof v === 'object') out.push(formEncode(v, key));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.filter(Boolean).join('&');
}

// Stripe remembers an idempotency key for 24 hours, tied to the API key that sent it, and refuses it
// from any other key ("cannot be replayed with the current credentials"). So every idempotency key
// includes a short fingerprint of the API key: a new key in Render starts clean. Setup can't make
// duplicates anyway, because it always looks for what already exists first.
export const keyTag = (cfg) => createHash('sha256').update(String(cfg.key || '')).digest('hex').slice(0, 10);

export async function stripeApi(cfg, path, { method = 'GET', body, idempotencyKey } = {}, fetchImpl = fetch) {
  const res = await fetchImpl(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      'Stripe-Version': STRIPE_VERSION,
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? formEncode(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Stripe ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Check a Stripe-Signature header ("t=...,v1=...") against the raw body. Stripe's libraries allow 300 s. */
export function verifyStripeSignature(rawBody, header, secret, { now = Date.now(), toleranceSec = 300 } = {}) {
  if (!secret || !header || typeof rawBody !== 'string') return false;
  const parts = String(header)
    .split(',')
    .map((p) => p.trim().split('='))
    .filter((kv) => kv.length >= 2);
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  const ts = Number(t);
  if (!Number.isFinite(ts) || !sigs.length) return false;
  if (Math.abs(now / 1000 - ts) > toleranceSec) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex'), 'hex');
  return sigs.some((s) => {
    const got = Buffer.from(s, 'hex');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** A subscription (pinned API shape) as a row for public.subscriptions, or null. */
export function subscriptionRow(sub, cfg, userIdHint = '') {
  if (!sub || sub.object !== 'subscription' || !sub.id) return null;
  const userId = String(sub.metadata?.user_id || userIdHint || '');
  if (!UUID.test(userId)) return null;
  const item = sub.items?.data?.[0] || {};
  const priceId = item.price?.id || '';
  const end = item.current_period_end || sub.current_period_end;
  return {
    subscription_id: String(sub.id),
    provider: 'stripe',
    user_id: userId,
    customer_id: sub.customer ? String(typeof sub.customer === 'object' ? sub.customer.id : sub.customer) : null,
    plan: priceId && priceId === cfg.prices.season ? 'season' : priceId && priceId === cfg.prices.diamond ? 'diamond' : 'monthly',
    price_id: priceId || null,
    status: String(sub.status || 'unknown'),
    current_period_end: end ? new Date(Number(end) * 1000).toISOString() : null,
    cancel_at_period_end: !!sub.cancel_at_period_end,
    event_time: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

// ---- Supabase (server secret key) -----------------------------------------------------------

function db(env, fetchImpl) {
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = env.SUPABASE_SECRET_KEY || '';
  if (!base || !key) throw new Error('Supabase secret key is not configured');
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  return (path, init = {}) => fetchImpl(`${base}${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(10000) });
}

export async function saveSubscription(row, env, fetchImpl = fetch) {
  const res = await db(env, fetchImpl)('/rest/v1/subscriptions?on_conflict=subscription_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
}

/** The student's subscriptions, newest first. */
export async function subscriptionsFor(userId, env, fetchImpl = fetch) {
  const res = await db(env, fetchImpl)(
    `/rest/v1/subscriptions?select=subscription_id,customer_id,status,plan,current_period_end,cancel_at_period_end&user_id=eq.${encodeURIComponent(userId)}&order=updated_at.desc`,
  );
  return res.ok ? res.json() : [];
}

export const isActive = (r, now = Date.now()) =>
  ['active', 'trialing', 'past_due'].includes(r.status) && (!r.current_period_end || new Date(r.current_period_end).valueOf() > now);

// ---- The three flows ------------------------------------------------------------------------

/** The student's Stripe customer: reused when it still exists in this mode, otherwise made. */
async function customerFor({ cfg, user, rows, fetchImpl }) {
  for (const id of [...new Set(rows.map((r) => r.customer_id).filter(Boolean))]) {
    const c = await stripeApi(cfg, `/customers/${encodeURIComponent(id)}`, {}, fetchImpl).catch((e) => {
      if (e.status === 404) return null; // a test-mode customer doesn't exist once Stripe is live
      throw e;
    });
    if (c && !c.deleted) {
      if (cfg.footer && c.invoice_settings?.footer !== cfg.footer)
        await stripeApi(cfg, `/customers/${c.id}`, { method: 'POST', body: { invoice_settings: { footer: cfg.footer } } }, fetchImpl);
      return c.id;
    }
  }
  const c = await stripeApi(
    cfg,
    '/customers',
    {
      method: 'POST',
      body: {
        email: user.email || undefined,
        metadata: { app: APP, user_id: user.id },
        ...(cfg.footer ? { invoice_settings: { footer: cfg.footer } } : {}),
      },
      idempotencyKey: `customer-${cfg.mode}-${user.id}-${keyTag(cfg)}`,
    },
    fetchImpl,
  );
  return c.id;
}

/**
 * The week pass: one payment, 7 days of Pro, never renews. Its own allowance keeps one week's AI cost
 * under what it sells for (credits roughly a cent each, a Local Scout search up to about a dollar).
 * It's a row in public.subscriptions like a plan (status active, plan 'week', ending after 7 days),
 * so every Pro check works; its id starts with "pass_" because there is no Stripe subscription.
 */
export const WEEK = { days: 7, credits: 300, scouts: 3, amount: 699 };
export const isPass = (row) => String(row?.subscription_id || '').startsWith('pass_');

/** The box at checkout. In the EU and UK a student can still withdraw within 14 days by law; asking
 * for Pro to start now means they then pay for the time they've had, instead of nothing. */
export function checkoutConsent(origin, trialDays = 0, pass = false) {
  const message = pass
    ? `I agree to Internium’s [Terms](${origin}/terms) and [billing policy](${origin}/subscriptions), and I want my ${WEEK.days}-day Pro pass to start now. It’s one payment and doesn’t renew. Payments aren’t refunded. In the EU or UK, if I withdraw within 14 days, I pay for the time I’ve already had.`
    : trialDays
    ? `I agree to Internium’s [Terms](${origin}/terms) and [billing policy](${origin}/subscriptions). Pro is free for ${trialDays} days, then my card is charged each month until I cancel. I can cancel before the trial ends on Internium’s Billing page and pay nothing. Payments aren’t refunded. In the EU or UK, if I withdraw within 14 days of the first payment, I pay for the time I’ve already had.`
    : `I agree to Internium’s [Terms](${origin}/terms) and [billing policy](${origin}/subscriptions), and I want Pro to start now. Payments aren’t refunded. In the EU or UK, if I withdraw within 14 days, I pay for the time I’ve already had.`;
  return { consent_collection: { terms_of_service: 'required' }, custom_text: { terms_of_service_acceptance: { message } } };
}

/** How long the free trial lasts. It's offered with the monthly plan, once per account (a first plan only). */
export const TRIAL_DAYS = 3;

/** Start Checkout for a signed-in student. Returns { url } or throws with .status. */
export async function startCheckout({ cfg, env, user, plan, origin, trial = false, fetchImpl = fetch, now = Date.now() }) {
  const price = cfg.prices[plan];
  if (!price || (plan === 'diamond' && !cfg.diamondReady)) throw Object.assign(new Error(plan === 'diamond' ? 'Diamond opens soon.' : 'That plan isn’t available.'), { status: 400 });
  if (cfg.mode === 'test' && !cfg.testers.includes(String(user.email || '').toLowerCase()))
    throw Object.assign(new Error('Pro checkout is being tested and opens soon.'), { status: 403, code: 'test_mode' });
  const rows = await subscriptionsFor(user.id, env, fetchImpl);
  const on = rows.find((r) => isActive(r, now));
  if (on && isPass(on))
    throw Object.assign(new Error(`Your week of Pro runs until ${new Date(on.current_period_end).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}. You can choose a plan after that.`), { status: 409, code: 'already_pro' });
  if (on) throw Object.assign(new Error('You already have a plan. Change it with Manage billing on the Plans page.'), { status: 409, code: 'already_pro' });
  if (trial && plan !== 'monthly') throw Object.assign(new Error('The free trial comes with the monthly plan.'), { status: 400 });
  // One free trial per account, and only before a first plan: someone who has paid (or trialled) before checks out normally.
  if (trial && rows.length) throw Object.assign(new Error('The free trial is for your first plan. You can still get Pro.'), { status: 409, code: 'trial_used' });
  const customer = await customerFor({ cfg, user, rows, fetchImpl });
  const tag = { app: APP, user_id: user.id, plan, ...(trial ? { trial: `${TRIAL_DAYS}d` } : {}) };
  const pass = plan === 'week';
  // The week pass is a single payment: no subscription, so nothing can renew. A receipt and an invoice come with it.
  const body = pass
    ? {
        mode: 'payment',
        customer,
        line_items: [{ price, quantity: 1 }],
        client_reference_id: user.id,
        metadata: tag,
        payment_intent_data: { metadata: tag, description: 'Internium Pro, one week' },
        invoice_creation: { enabled: 'true', invoice_data: { metadata: tag, description: `Internium Pro for ${WEEK.days} days. One payment, doesn’t renew.` } },
        allow_promotion_codes: 'true',
        billing_address_collection: cfg.tax ? 'required' : 'auto',
        ...(cfg.tax ? { automatic_tax: { enabled: 'true' }, customer_update: { address: 'auto' } } : {}),
        success_url: `${origin}/#plans/thanks`,
        cancel_url: `${origin}/#plans`,
      }
    : {
    mode: 'subscription',
    customer,
    line_items: [{ price, quantity: 1 }],
    client_reference_id: user.id,
    subscription_data: {
      metadata: tag,
      // The trial: no charge for 3 days, card taken now. With no card at the end, Stripe cancels instead of billing.
      ...(trial ? { trial_period_days: TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } } : {}),
    },
    ...(trial ? { payment_method_collection: 'always' } : {}),
    metadata: tag,
    allow_promotion_codes: 'true',
    billing_address_collection: cfg.tax ? 'required' : 'auto',
    ...(cfg.tax ? { automatic_tax: { enabled: 'true' }, customer_update: { address: 'auto' } } : {}),
    success_url: `${origin}/#plans/thanks`,
    cancel_url: `${origin}/#plans`,
      };
  // One session per student, plan and minute, so a double click doesn't make two.
  const key = `checkout-${user.id}-${plan}${trial ? '-trial' : ''}-${Math.floor(now / 60000)}`;
  let session;
  try {
    // The student ticks a box: they accept the terms, want Pro to start now and know payments aren't refunded.
    session = await stripeApi(cfg, '/checkout/sessions', { method: 'POST', body: { ...body, ...checkoutConsent(origin, trial ? TRIAL_DAYS : 0, pass) }, idempotencyKey: `${key}-terms` }, fetchImpl);
  } catch (e) {
    // Stripe refuses the box until a Terms of service URL is saved in Settings → Public details.
    if (e.status !== 400 || !/terms of service/i.test(e.message)) throw e;
    console.error('Stripe: checkout opened without the terms box. Add https://internium.app/terms as the Terms of service URL in Stripe → Settings → Public details.');
    session = await stripeApi(cfg, '/checkout/sessions', { method: 'POST', body, idempotencyKey: key }, fetchImpl);
  }
  if (!/^https:\/\/checkout\.stripe\.com\//.test(session.url || '')) throw Object.assign(new Error('Stripe didn’t return a checkout page.'), { status: 502 });
  return { url: session.url };
}

/**
 * Open one task on Stripe's billing page, then come back to Internium's Billing page:
 *   card: change the payment card    plan: move to another plan (Pro to Diamond)
 * Cancelling isn't one of them: it happens only on Internium's Billing page (setCancel), and
 * Internium's portal settings switch Stripe's own cancel button off (lib/stripe-setup.mjs).
 */
export async function openPortal({ cfg, env, user, origin, flow = 'card', fetchImpl = fetch, now = Date.now() }) {
  if (!['card', 'plan'].includes(flow)) throw Object.assign(new Error('That billing page doesn’t exist.'), { status: 400 });
  const rows = await subscriptionsFor(user.id, env, fetchImpl);
  const customer = rows.find((r) => r.customer_id)?.customer_id;
  if (!customer) throw Object.assign(new Error('There’s no billing account for you yet.'), { status: 404 });
  const back = `${origin}/#plans/billing`;
  let flowData = { type: 'payment_method_update' };
  if (flow === 'plan') {
    const cur = rows.find((r) => isActive(r, now));
    if (!cur) throw Object.assign(new Error('You don’t have a plan to change.'), { status: 404 });
    if (isPass(cur)) throw Object.assign(new Error('A week pass can’t be changed. When it ends, you can choose a plan.'), { status: 409 });
    flowData = { type: 'subscription_update', subscription_update: { subscription: cur.subscription_id } };
  }
  const body = {
    customer,
    return_url: back,
    flow_data: { ...flowData, after_completion: { type: 'redirect', redirect: { return_url: back } } },
    ...(cfg.portal ? { configuration: cfg.portal } : {}),
  };
  const portal = await stripeApi(cfg, '/billing_portal/sessions', { method: 'POST', body }, fetchImpl);
  if (!/^https:\/\/billing\.stripe\.com\//.test(portal.url || '')) throw Object.assign(new Error('Stripe didn’t return a billing page.'), { status: 502 });
  return { url: portal.url };
}

const PLAN_NAMES = { week: 'Internium Pro, one week', monthly: 'Internium Pro, monthly', season: 'Internium Pro, season (4 months)', diamond: 'Internium Diamond' };
const seconds = (s) => (s ? new Date(Number(s) * 1000).toISOString() : null);
const idOf = (v) => (v && typeof v === 'object' ? v.id : v) || '';

/** Which of Internium's plans a Stripe price is, or ''. */
function planOfPrice(cfg, price) {
  const id = idOf(price);
  return Object.entries(cfg.prices).find(([, p]) => p === id)?.[0] || '';
}

/**
 * Everything on the Billing page: the current plan (what it costs, when it renews or ends, the card)
 * and every payment with its refunds. Only Internium's own subscriptions and invoices: the Stripe
 * account is shared with Readily, so invoices for any other subscription are left out.
 */
export async function billingDetails({ cfg, env, user, fetchImpl = fetch, now = Date.now() }) {
  const rows = await subscriptionsFor(user.id, env, fetchImpl);
  const mine = new Set(rows.map((r) => r.subscription_id).filter(Boolean));
  const customers = [...new Set(rows.map((r) => r.customer_id).filter(Boolean))];
  const cur = rows.find((r) => isActive(r, now)) || null;

  let plan = null;
  if (cur && isPass(cur))
    plan = { plan: 'week', status: 'active', amount: WEEK.amount, currency: 'usd', periodEnd: cur.current_period_end, cancelAtPeriodEnd: true, card: null, pass: true };
  else if (cur) {
    const sub = await stripeApi(cfg, `/subscriptions/${encodeURIComponent(cur.subscription_id)}?expand[]=default_payment_method`, {}, fetchImpl);
    if (isOurs(sub, cfg)) {
      const item = sub.items?.data?.[0] || {};
      const card = sub.default_payment_method?.card;
      plan = {
        plan: planOfPrice(cfg, item.price) || cur.plan,
        status: String(sub.status || cur.status),
        amount: Number(item.price?.unit_amount ?? 0),
        currency: String(item.price?.currency || 'usd'),
        periodEnd: seconds(item.current_period_end || sub.current_period_end) || cur.current_period_end,
        cancelAtPeriodEnd: !!sub.cancel_at_period_end,
        card: card ? { brand: String(card.brand || ''), last4: String(card.last4 || '') } : null,
      };
    }
  }

  const history = [];
  for (const customer of customers) {
    const c = encodeURIComponent(customer);
    const [invoices, charges] = await Promise.all([
      stripeApi(cfg, `/invoices?customer=${c}&limit=24&expand[]=data.payments`, {}, fetchImpl).catch((e) => {
        if (e.status === 404) return { data: [] }; // a test-mode customer is gone once Stripe is live
        throw e;
      }),
      stripeApi(cfg, `/charges?customer=${c}&limit=48&expand[]=data.refunds`, {}, fetchImpl).catch(() => ({ data: [] })),
    ]);
    const byIntent = new Map((charges.data || []).map((ch) => [idOf(ch.payment_intent), ch]));
    for (const inv of invoices.data || []) {
      const lines = inv.lines?.data || [];
      const subId = idOf(inv.parent?.subscription_details?.subscription) || idOf(inv.subscription);
      const linePlan = lines.map((l) => planOfPrice(cfg, l.pricing?.price_details?.price || l.price)).find(Boolean);
      if (!mine.has(subId) && !linePlan) continue;
      if (inv.status === 'draft' || inv.status === 'void' || !(inv.amount_paid || inv.amount_due)) continue;
      const intent = (inv.payments?.data || []).map((p) => idOf(p.payment?.payment_intent)).find(Boolean);
      const charge = intent ? byIntent.get(intent) : null;
      const refunded = Number(charge?.amount_refunded || 0);
      const refunds = (charge?.refunds?.data || []).filter((r) => r.status === 'succeeded');
      const paid = inv.status === 'paid';
      history.push({
        id: String(inv.id),
        date: seconds(inv.status_transitions?.paid_at || inv.created),
        description: PLAN_NAMES[linePlan] || String(lines[0]?.description || 'Internium'),
        amount: Number(paid ? inv.amount_paid : inv.amount_due),
        currency: String(inv.currency || 'usd'),
        status: !paid ? (inv.status === 'open' ? 'due' : 'unpaid') : refunded && refunded >= Number(inv.amount_paid) ? 'refunded' : refunded ? 'part_refunded' : 'paid',
        refunded,
        refundedOn: refunds.length ? seconds(Math.max(...refunds.map((r) => r.created))) : null,
        period: lines[0]?.period ? { start: seconds(lines[0].period.start), end: seconds(lines[0].period.end) } : null,
        receipt: String(charge?.receipt_url || inv.hosted_invoice_url || '') || null,
        pdf: String(inv.invoice_pdf || '') || null,
      });
    }
  }
  history.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { plan, history, canChangeCard: customers.length > 0 };
}

/**
 * Cancel the student's plan at the end of the period they paid for, or keep it after all
 * (cancel: false). The only place a plan is cancelled. Saves the change straight away so the page
 * shows it without waiting for Stripe's webhook.
 */
export async function setCancel({ cfg, env, user, cancel, reason = '', fetchImpl = fetch, now = Date.now() }) {
  const rows = await subscriptionsFor(user.id, env, fetchImpl);
  const cur = rows.find((r) => isActive(r, now));
  if (!cur) throw Object.assign(new Error('You don’t have a plan to cancel.'), { status: 404 });
  if (isPass(cur)) throw Object.assign(new Error('Your week pass ends by itself. There’s nothing to cancel, and you won’t be charged again.'), { status: 409, code: 'pass' });
  const id = encodeURIComponent(cur.subscription_id);
  const sub = await stripeApi(cfg, `/subscriptions/${id}`, {}, fetchImpl);
  if (!isOurs(sub, cfg) || (sub.metadata?.user_id && sub.metadata.user_id !== user.id))
    throw Object.assign(new Error('You don’t have a plan to cancel.'), { status: 404 });
  const REASONS = ['too_expensive', 'unused', 'missing_features', 'switched_service', 'too_complex', 'low_quality', 'other'];
  const body = {
    cancel_at_period_end: cancel ? 'true' : 'false',
    ...(cancel && REASONS.includes(reason) ? { cancellation_details: { feedback: reason } } : {}),
  };
  const updated = await stripeApi(cfg, `/subscriptions/${id}`, { method: 'POST', body }, fetchImpl);
  const row = subscriptionRow(updated, cfg, user.id);
  if (row) await saveSubscription(row, env, fetchImpl);
  return { cancelAtPeriodEnd: !!updated.cancel_at_period_end, periodEnd: row?.current_period_end || cur.current_period_end };
}

export const WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'invoice.paid',
  'invoice.payment_failed',
];
const EVENTS = new Set(WEBHOOK_EVENTS);

/** Whether a subscription is Internium's. The Stripe account may also bill other sites. */
export function isOurs(sub, cfg) {
  const prices = new Set(Object.values(cfg.prices));
  return sub?.metadata?.app === APP || (sub?.items?.data || []).some((i) => prices.has(i.price?.id));
}

/**
 * A paid week pass as a row for public.subscriptions, from a Checkout Session read fresh from Stripe,
 * or null. It runs for 7 days from when checkout started; the same session always gives the same row.
 */
export function passRow(session, cfg) {
  if (!session || session.object !== 'checkout.session' || session.mode !== 'payment' || !/^cs_[A-Za-z0-9_]+$/.test(String(session.id || ''))) return null;
  if (session.metadata?.app !== APP || session.metadata?.plan !== 'week' || session.payment_status !== 'paid') return null;
  const userId = String(session.metadata?.user_id || session.client_reference_id || '');
  if (!UUID.test(userId) || !Number(session.created)) return null;
  const start = Number(session.created) * 1000;
  return {
    subscription_id: `pass_${session.id}`,
    provider: 'stripe',
    user_id: userId,
    customer_id: session.customer ? String(typeof session.customer === 'object' ? session.customer.id : session.customer) : null,
    plan: 'week',
    price_id: cfg.prices.week || null,
    status: 'active',
    current_period_end: new Date(start + WEEK.days * 86400000).toISOString(),
    cancel_at_period_end: true,
    event_time: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

/** Handle one verified event: read the subscription fresh from Stripe and save it if it's ours. */
export async function handleEvent(event, { cfg, env, fetchImpl = fetch }) {
  if (!EVENTS.has(event?.type)) return 'ignored';
  const obj = event.data?.object || {};
  if (obj.metadata?.app && obj.metadata.app !== APP) return 'not_ours';
  // A week pass: a one-time payment. Read the session fresh, and save it only once Stripe says it's paid.
  if (obj.object === 'checkout.session' && obj.mode === 'payment') {
    if (obj.metadata?.app !== APP || !/^cs_[A-Za-z0-9_]+$/.test(String(obj.id || ''))) return 'not_ours';
    const session = await stripeApi(cfg, `/checkout/sessions/${obj.id}`, {}, fetchImpl);
    const row = passRow(session, cfg);
    if (!row) return 'ignored';
    await saveSubscription(row, env, fetchImpl);
    return 'saved';
  }
  const subId =
    obj.object === 'subscription' ? obj.id : typeof obj.subscription === 'string' ? obj.subscription : obj.subscription?.id || obj.parent?.subscription_details?.subscription;
  if (!subId || !/^sub_[A-Za-z0-9]+$/.test(subId)) return 'ignored';
  const hint = obj.object === 'checkout.session' ? obj.client_reference_id : '';
  const sub = await stripeApi(cfg, `/subscriptions/${subId}`, {}, fetchImpl);
  if (!isOurs(sub, cfg)) return 'not_ours';
  const row = subscriptionRow(sub, cfg, hint);
  if (!row) return 'ignored';
  await saveSubscription(row, env, fetchImpl);
  return 'saved';
}

/** The site's own address for return links: SITE_URL, or the request's host. */
export function siteOrigin(env, req) {
  const fixed = String(env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(fixed)) return fixed;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  return /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? `${proto === 'https' ? 'https' : 'http'}://${host}` : '';
}

export { db as serviceDb };
