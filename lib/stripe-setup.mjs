// Stripe sets itself up: with only STRIPE_SECRET_KEY, the server makes sure on every start that
// the Stripe account has Internium's product, prices, webhook endpoint and Customer Portal
// settings, creating whatever is missing. Nothing has to be clicked together in Stripe.
//
// The account may also bill other sites (Readily), so everything here is found by Internium's own
// metadata or lookup keys, and the account's default portal settings are never touched.
import { APP, STRIPE_VERSION, WEBHOOK_EVENTS, stripeApi, serviceDb, keyTag } from './stripe.mjs';

export const PRODUCT = {
  name: 'Internium Pro',
  description: '1,000 AI credits a month for internship and research applications, Local Scout and form filling.',
  tax_code: 'txcd_10103000', // SaaS, personal use
};
// Diamond is its own product, so checkout, receipts and the billing portal show its own name.
export const PRODUCTS = {
  pro: PRODUCT,
  diamond: {
    name: 'Internium Diamond',
    description: '2,500 AI credits a month, a larger Local Scout allowance and everything in Pro.',
    tax_code: 'txcd_10103000',
  },
};
export const PLANS = [
  { plan: 'monthly', lookup: 'internium_pro_month_1999', amount: 1999, every: 1, nickname: 'Pro, every month' },
  { plan: 'season', lookup: 'fieldwork_pro_season_7900', amount: 7900, every: 4, nickname: 'Pro, every 4 months' },
  { plan: 'diamond', product: 'diamond', lookup: 'internium_diamond_month_4999', amount: 4999, every: 1, nickname: 'Diamond, every month' },
  // One payment for 7 days of Pro (WEEK in lib/stripe.mjs). Not a subscription, so not in the billing portal.
  { plan: 'week', lookup: 'internium_pro_week_699', amount: 699, once: true, nickname: 'Pro, one week (no renewal)' },
];
/** The product a plan's price belongs to. `products` is one id (Pro only) or { pro, diamond }. */
const productOf = (products, plan) => (typeof products === 'string' ? (plan.product ? '' : products) : products[plan.product || 'pro'] || '');
const CURRENCY = 'usd';

const q = (params) =>
  Object.entries(params)
    .flatMap(([k, v]) => (Array.isArray(v) ? v.map((x, i) => `${encodeURIComponent(`${k}[${i}]`)}=${encodeURIComponent(x)}`) : [`${encodeURIComponent(k)}=${encodeURIComponent(v)}`]))
    .join('&');

async function listAll(cfg, path, params, fetchImpl) {
  const out = [];
  let after = '';
  for (let page = 0; page < 10; page++) {
    const res = await stripeApi(cfg, `${path}?${q({ limit: 100, ...params, ...(after ? { starting_after: after } : {}) })}`, {}, fetchImpl);
    out.push(...(res.data || []));
    if (!res.has_more || !res.data?.length) break;
    after = res.data[res.data.length - 1].id;
  }
  return out;
}

/** The public https address Stripe should call: SITE_URL, or the address Render gives the service. */
export function publicUrl(env) {
  for (const v of [env.SITE_URL, env.RENDER_EXTERNAL_URL]) {
    const u = String(v || '').trim().replace(/\/+$/, '');
    if (/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(u)) return u;
  }
  return '';
}

export async function ensureProduct(cfg, fetchImpl, kind = 'pro') {
  const PRODUCT = PRODUCTS[kind];
  const all = await listAll(cfg, '/products', {}, fetchImpl);
  const found = all.find((p) => p.metadata?.fieldwork_plan === kind);
  if (found) {
    // Keep the name students see at checkout and on receipts current (e.g. after a rename).
    const update = {
      ...(found.active ? {} : { active: 'true' }),
      ...(found.name === PRODUCT.name ? {} : { name: PRODUCT.name }),
      ...(found.description === PRODUCT.description ? {} : { description: PRODUCT.description }),
    };
    if (Object.keys(update).length) await stripeApi(cfg, `/products/${found.id}`, { method: 'POST', body: update }, fetchImpl);
    return found.id;
  }
  const p = await stripeApi(
    cfg,
    '/products',
    { method: 'POST', body: { ...PRODUCT, metadata: { app: APP, fieldwork_plan: kind } }, idempotencyKey: `fieldwork-product-${kind}-v1-${keyTag(cfg)}` },
    fetchImpl,
  );
  return p.id;
}

/** Prices are found by lookup key. A price whose amount or period changed is replaced, keeping the key. */
export async function ensurePrices(cfg, products, fetchImpl) {
  const plans = PLANS.filter((p) => productOf(products, p));
  const found = await stripeApi(cfg, `/prices?${q({ active: 'true', limit: 10, lookup_keys: plans.map((p) => p.lookup) })}`, {}, fetchImpl);
  const prices = {};
  for (const plan of plans) {
    const product = productOf(products, plan);
    const have = (found.data || []).find((p) => p.lookup_key === plan.lookup);
    const fits =
      have &&
      have.unit_amount === plan.amount &&
      have.currency === CURRENCY &&
      (plan.once ? !have.recurring : have.recurring?.interval === 'month' && have.recurring?.interval_count === plan.every) &&
      (typeof have.product === 'string' ? have.product : have.product?.id) === product;
    if (fits) {
      prices[plan.plan] = have.id;
      continue;
    }
    const made = await stripeApi(
      cfg,
      '/prices',
      {
        method: 'POST',
        body: {
          product,
          currency: CURRENCY,
          unit_amount: plan.amount,
          ...(plan.once ? {} : { recurring: { interval: 'month', interval_count: plan.every } }),
          lookup_key: plan.lookup,
          transfer_lookup_key: 'true',
          tax_behavior: 'inclusive', // the price shown is the price paid
          nickname: plan.nickname,
          metadata: { app: APP, plan: plan.plan },
        },
        idempotencyKey: `fieldwork-price-${plan.lookup}-${product}-${keyTag(cfg)}`,
      },
      fetchImpl,
    );
    prices[plan.plan] = made.id;
  }
  return prices;
}

/** Internium's own portal settings (never the account default, which another site may use). */
export async function ensurePortal(cfg, { product, prices, site }, fetchImpl) {
  const body = {
    business_profile: {
      headline: 'Internium Pro: manage your plan',
      ...(site ? { privacy_policy_url: `${site}/privacy`, terms_of_service_url: `${site}/terms` } : {}),
    },
    ...(site ? { default_return_url: `${site}/#plans/billing` } : {}),
    features: {
      customer_update: { enabled: 'true', allowed_updates: ['email', 'address', 'tax_id'] },
      invoice_history: { enabled: 'true' },
      payment_method_update: { enabled: 'true' },
      // Cancelling happens only on Internium's own Billing page (#plans/billing, setCancel in lib/stripe.mjs).
      subscription_cancel: { enabled: 'false' },
      subscription_update: {
        enabled: 'true',
        default_allowed_updates: ['price'],
        proration_behavior: 'always_invoice',
        products:
          typeof product === 'string'
            ? [{ product, prices: PLANS.filter((p) => !p.once && prices[p.plan]).map((p) => prices[p.plan]) }]
            : Object.entries(product)
                // Diamond can be switched to only once the database gives it its credits (cfg.diamondReady).
                .filter(([kind]) => kind !== 'diamond' || cfg.diamondReady)
                .map(([kind, id]) => ({ product: id, prices: PLANS.filter((p) => !p.once && (p.product || 'pro') === kind && prices[p.plan]).map((p) => prices[p.plan]) }))
                .filter((p) => p.product && p.prices.length),
      },
    },
    metadata: { app: APP },
  };
  const mine = (await listAll(cfg, '/billing_portal/configurations', {}, fetchImpl)).find((c) => c.metadata?.app === APP && !c.is_default);
  if (mine) {
    await stripeApi(cfg, `/billing_portal/configurations/${mine.id}`, { method: 'POST', body: { ...body, active: 'true' } }, fetchImpl);
    return mine.id;
  }
  const made = await stripeApi(cfg, '/billing_portal/configurations', { method: 'POST', body, idempotencyKey: `fieldwork-portal-${typeof product === 'string' ? product : product.pro}-${keyTag(cfg)}` }, fetchImpl);
  return made.id;
}

export async function taxIsOn(cfg, fetchImpl) {
  try {
    return (await stripeApi(cfg, '/tax/settings', {}, fetchImpl)).status === 'active';
  } catch {
    return false;
  }
}

// The webhook's signing secret is only shown when the endpoint is made, so it's kept in a
// service-only Supabase table (supabase/011_stripe_setup.sql), one row per mode.
export function webhookStore(env, fetchImpl) {
  return {
    async get(mode) {
      const res = await serviceDb(env, fetchImpl)(`/rest/v1/stripe_webhooks?select=endpoint_id,secret,url&mode=eq.${mode}`);
      if (!res.ok) throw new Error(`Supabase ${res.status}`);
      return (await res.json())[0] || null;
    },
    async set(mode, row) {
      const res = await serviceDb(env, fetchImpl)('/rest/v1/stripe_webhooks?on_conflict=mode', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ mode, ...row, updated_at: new Date().toISOString() }),
      });
      if (!res.ok) throw new Error(`Supabase ${res.status}`);
    },
  };
}

export async function ensureWebhook(cfg, { url, store, log = () => {} }, fetchImpl) {
  let saved = null;
  try {
    saved = await store.get(cfg.mode);
  } catch (e) {
    log(`Stripe: couldn't read the saved webhook (${e.message}). Run supabase/011_stripe_setup.sql so it survives restarts.`);
  }
  const events = [...WEBHOOK_EVENTS].sort();
  if (saved?.endpoint_id && saved.secret && saved.url === url) {
    const ep = await stripeApi(cfg, `/webhook_endpoints/${encodeURIComponent(saved.endpoint_id)}`, {}, fetchImpl).catch((e) => {
      if (e.status === 404) return null;
      throw e;
    });
    if (ep && ep.url === url) {
      const same = [...(ep.enabled_events || [])].sort().join() === events.join();
      if (!same || ep.status !== 'enabled')
        await stripeApi(cfg, `/webhook_endpoints/${ep.id}`, { method: 'POST', body: { enabled_events: events, disabled: 'false' } }, fetchImpl);
      return { secret: saved.secret, id: ep.id, created: false };
    }
  }
  // Ours but unusable (secret lost, or the site moved): remove it so Stripe doesn't call twice.
  for (const ep of await listAll(cfg, '/webhook_endpoints', {}, fetchImpl)) {
    if (ep.metadata?.app === APP && (ep.url === url || ep.id === saved?.endpoint_id))
      await stripeApi(cfg, `/webhook_endpoints/${ep.id}`, { method: 'DELETE' }, fetchImpl).catch(() => {});
  }
  const ep = await stripeApi(
    cfg,
    '/webhook_endpoints',
    {
      method: 'POST',
      body: { url, enabled_events: events, api_version: STRIPE_VERSION, description: 'Internium: keeps Pro subscriptions in step', metadata: { app: APP } },
    },
    fetchImpl,
  );
  try {
    await store.set(cfg.mode, { endpoint_id: ep.id, secret: ep.secret, url });
  } catch (e) {
    log(`Stripe: couldn't save the webhook secret (${e.message}); a new endpoint will be made on the next start.`);
  }
  return { secret: ep.secret, id: ep.id, created: true };
}

/** Fill in cfg (prices, portal, tax, webhook secret). Safe to run on every start. */
export async function ensureStripe(cfg, { env, fetchImpl = fetch, log = console.log } = {}) {
  const site = publicUrl(env);
  const product = { pro: await ensureProduct(cfg, fetchImpl, 'pro'), diamond: await ensureProduct(cfg, fetchImpl, 'diamond') };
  const prices = await ensurePrices(cfg, product, fetchImpl);
  cfg.prices = { ...prices, ...cfg.prices }; // prices set by hand win
  cfg.products = product;
  cfg.portalByHand = cfg.portalByHand ?? !!cfg.portal;
  if (!cfg.portalByHand) cfg.portal = await ensurePortal(cfg, { product, prices: cfg.prices, site }, fetchImpl);
  if (cfg.tax === null) cfg.tax = await taxIsOn(cfg, fetchImpl);
  let hook = 'set by hand';
  if (!cfg.webhookSecret) {
    if (site) {
      const w = await ensureWebhook(cfg, { url: `${site}/api/stripe/webhook`, store: webhookStore(env, fetchImpl), log }, fetchImpl);
      cfg.webhookSecret = w.secret;
      hook = `${site}/api/stripe/webhook${w.created ? ' (new)' : ''}`;
    } else hook = 'none: set SITE_URL to a public https address';
  }
  cfg.status = 'ready';
  log(
    `Stripe ready (${cfg.mode} mode): ${Object.keys(cfg.prices).join(' and ')} prices, portal ${cfg.portal}, ` +
      `tax ${cfg.tax ? 'on' : 'off'}${cfg.footer ? ', invoice note on' : ''}, webhook ${hook}` +
      (cfg.mode === 'test' ? `, ${cfg.testers.length} tester account(s) may check out` : ''),
  );
  return cfg;
}

/** Diamond just became available: let Pro subscribers move up to it in the billing portal. */
export async function refreshPortal(cfg, { env, fetchImpl = fetch } = {}) {
  if (!cfg.products || cfg.portalByHand) return;
  cfg.portal = await ensurePortal(cfg, { product: cfg.products, prices: cfg.prices, site: publicUrl(env) }, fetchImpl);
}

/** Run setup now, and again every few minutes until it works (say Stripe was briefly down). */
export function startStripeSetup(cfg, { env, fetchImpl = fetch, log = console.log, retryMs = 5 * 60_000 } = {}) {
  let timer;
  const run = () =>
    ensureStripe(cfg, { env, fetchImpl, log }).catch((e) => {
      cfg.status = 'error';
      log(`Stripe setup failed: ${e.message}. Trying again in ${Math.round(retryMs / 60000)} min.`);
      timer = setTimeout(run, retryMs);
      timer.unref?.();
    });
  const first = run();
  return { done: first, stop: () => clearTimeout(timer) };
}
