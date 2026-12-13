// Stripe billing for Pro: Checkout for new subscriptions, the Customer Portal for changes and
// cancelling, and a signed webhook that keeps public.subscriptions in step with Stripe.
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
  for (const [plan, name] of [['monthly', 'STRIPE_PRICE_MONTHLY'], ['season', 'STRIPE_PRICE_SEASON'], ['diamond', 'STRIPE_PRICE_DIAMOND']]) {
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

/** The box at checkout. In the EU and UK a student can still withdraw within 14 days by law; asking
 * for Pro to start now means they then pay for the time they've had, instead of nothing. */
export function checkoutConsent(origin) {
  return {
    consent_collection: { terms_of_service: 'required' },
    custom_text: {
      terms_of_service_acceptance: {
        message: `I agree to Internium’s [Terms](${origin}/terms) and [billing policy](${origin}/subscriptions), and I want Pro to start now. Payments aren’t refunded. In the EU or UK, if I withdraw within 14 days, I pay for the time I’ve already had.`,
      },
    },
  };
}

/** Start Checkout for a signed-in student. Returns { url } or throws with .status. */
export async function startCheckout({ cfg, env, user, plan, origin, fetchImpl = fetch, now = Date.now() }) {
  const price = cfg.prices[plan];
  if (!price || (plan === 'diamond' && !cfg.diamondReady)) throw Object.assign(new Error(plan === 'diamond' ? 'Diamond opens soon.' : 'That plan isn’t available.'), { status: 400 });
  if (cfg.mode === 'test' && !cfg.testers.includes(String(user.email || '').toLowerCase()))
    throw Object.assign(new Error('Pro checkout is being tested and opens soon.'), { status: 403, code: 'test_mode' });
  const rows = await subscriptionsFor(user.id, env, fetchImpl);
  if (rows.some((r) => isActive(r, now))) throw Object.assign(new Error('You already have a plan. Change it with Manage billing on the Plans page.'), { status: 409, code: 'already_pro' });
  const customer = await customerFor({ cfg, user, rows, fetchImpl });
  const tag = { app: APP, user_id: user.id, plan };
  const body = {
    mode: 'subscription',
    customer,
    line_items: [{ price, quantity: 1 }],
    client_reference_id: user.id,
    subscription_data: { metadata: tag },
    metadata: tag,
    allow_promotion_codes: 'true',
    billing_address_collection: cfg.tax ? 'required' : 'auto',
    ...(cfg.tax ? { automatic_tax: { enabled: 'true' }, customer_update: { address: 'auto' } } : {}),
    success_url: `${origin}/#plans/thanks`,
    cancel_url: `${origin}/#plans`,
  };
  // One session per student, plan and minute, so a double click doesn't make two.
  const key = `checkout-${user.id}-${plan}-${Math.floor(now / 60000)}`;
  let session;
  try {
    // The student ticks a box: they accept the terms, want Pro to start now and know payments aren't refunded.
    session = await stripeApi(cfg, '/checkout/sessions', { method: 'POST', body: { ...body, ...checkoutConsent(origin) }, idempotencyKey: `${key}-terms` }, fetchImpl);
  } catch (e) {
    // Stripe refuses the box until a Terms of service URL is saved in Settings → Public details.
    if (e.status !== 400 || !/terms of service/i.test(e.message)) throw e;
    console.error('Stripe: checkout opened without the terms box. Add https://internium.app/terms as the Terms of service URL in Stripe → Settings → Public details.');
    session = await stripeApi(cfg, '/checkout/sessions', { method: 'POST', body, idempotencyKey: key }, fetchImpl);
  }
  if (!/^https:\/\/checkout\.stripe\.com\//.test(session.url || '')) throw Object.assign(new Error('Stripe didn’t return a checkout page.'), { status: 502 });
  return { url: session.url };
}

/** Open the Customer Portal for a student who has paid before, with Internium's own settings. */
export async function openPortal({ cfg, env, user, origin, fetchImpl = fetch }) {
  const rows = await subscriptionsFor(user.id, env, fetchImpl);
  const customer = rows.find((r) => r.customer_id)?.customer_id;
  if (!customer) throw Object.assign(new Error('There’s no billing account for you yet.'), { status: 404 });
  const body = { customer, return_url: `${origin}/#plans`, ...(cfg.portal ? { configuration: cfg.portal } : {}) };
  const portal = await stripeApi(cfg, '/billing_portal/sessions', { method: 'POST', body }, fetchImpl);
  if (!/^https:\/\/billing\.stripe\.com\//.test(portal.url || '')) throw Object.assign(new Error('Stripe didn’t return a billing page.'), { status: 502 });
  return { url: portal.url };
}

export const WEBHOOK_EVENTS = [
  'checkout.session.completed',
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

/** Handle one verified event: read the subscription fresh from Stripe and save it if it's ours. */
export async function handleEvent(event, { cfg, env, fetchImpl = fetch }) {
  if (!EVENTS.has(event?.type)) return 'ignored';
  const obj = event.data?.object || {};
  if (obj.metadata?.app && obj.metadata.app !== APP) return 'not_ours';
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
