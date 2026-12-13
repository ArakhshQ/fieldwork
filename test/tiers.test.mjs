// Diamond, the free Connect searches, and "a town or a state" in one box.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPro, CREDITS } from '../lib/pro.mjs';
import { createScoutLimits } from '../lib/scout-limits.mjs';
import { publicBilling, stripeConfig } from '../lib/stripe.mjs';
import { townState } from '../lib/locations.mjs';
import { scoutWishes } from '../lib/scout.mjs';

test('a town is enough when we can tell which one; a state alone is a state', () => {
  assert.deepEqual(townState('boston'), { city: 'Boston', state: 'MA', many: false });
  assert.deepEqual(townState('Buffalo NY'), { city: 'Buffalo', state: 'NY', many: false });
  assert.deepEqual(townState('Ann Arbor, Michigan'), { city: 'Ann Arbor', state: 'MI', many: false });
  assert.deepEqual(townState('Texas'), { city: '', state: 'TX', many: false });
  assert.deepEqual(townState('West Virginia'), { city: '', state: 'WV', many: false });
  assert.deepEqual(townState('New York'), { city: 'New York', state: 'NY', many: false });
  assert.deepEqual(townState('Portland', 'Maine'), { city: 'Portland', state: 'ME', many: false }, 'a state they picked wins');
  const s = townState('Springfield');
  assert.equal(s.state, '');
  assert.equal(s.many, true, 'several states have one, so we ask');
});

test('Local Scout takes a town without its state, and asks when it can’t tell', () => {
  const w = scoutWishes({ city: 'Boston', field: 'marketing' });
  assert.equal(w.city, 'Boston');
  assert.equal(w.state, 'MA');
  assert.throws(() => scoutWishes({ city: 'Springfield', field: 'marketing' }), /Pick the state/);
  assert.throws(() => scoutWishes({ city: '', field: 'marketing' }), /Add a town/);
});

test('free accounts get two Connect searches a month; a failed one comes back', async () => {
  const limits = createScoutLimits({ env: {}, clock: () => Date.parse('2026-12-13T10:00:00Z') });
  const who = { kind: 'free', plan: 'free', id: 'u-1' };
  assert.deepEqual(await limits.connectStatus(who), { left: 2, of: 2, resets: '2027-01-01' });
  const a = await limits.claimConnect(who);
  assert.equal(a.ok, true);
  assert.equal(a.left, 1);
  await a.release(false); // it never ran
  assert.equal((await limits.connectStatus(who)).left, 2);
  assert.equal((await limits.claimConnect(who)).ok, true);
  assert.equal((await limits.claimConnect(who)).ok, true);
  const third = await limits.claimConnect(who);
  assert.equal(third.ok, false);
  assert.equal(third.of, 2);
  assert.equal((await limits.claimConnect({ ...who, id: 'u-2' })).ok, true, 'counted per student');
});

test('Diamond is Pro with 2,500 credits and a larger Local Scout week', async () => {
  const fetchImpl = async (url) => {
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (url.includes('/auth/v1/user')) return json({ id: 'u-9', email: 'd@example.com' });
    if (url.includes('/rest/v1/subscriptions')) return json([{ status: 'active', plan: 'diamond', current_period_end: null }]);
    if (url.includes('/rest/v1/pilot_members')) return json([]);
    if (url.includes('/rest/v1/ai_usage')) return json([{ action: 'credits', count: 300 }]);
    return json(null);
  };
  const pro = createPro({ env: { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk' }, fetchImpl });
  const who = await pro.identify({ headers: { authorization: 'Bearer jwt' } });
  assert.equal(who.plan, 'pro', 'every Pro check still holds');
  assert.equal(who.tier, 'diamond');
  assert.deepEqual(await pro.remaining(who), { credits: CREDITS.diamond - 300, cap: 2500 });

  // The week: Pro's $2 is used up by $2 of searches; Diamond's $5 isn't.
  const limits = createScoutLimits({ env: {}, clock: () => Date.parse('2026-12-16T10:00:00Z') });
  for (const [tier, okAfter] of [['pro', false], ['diamond', true]]) {
    const w = { kind: 'subscriber', plan: 'pro', tier, id: `u-${tier}` };
    for (let i = 0; i < 2; i++) await (await limits.claim(w, 1)).settle(1);
    assert.equal((await limits.claim(w, 1)).ok, okAfter, tier);
  }
});

test('Diamond isn’t offered until the database knows about it', () => {
  const cfg = stripeConfig({ STRIPE_SECRET_KEY: 'sk_live_abc', STRIPE_PRICE_MONTHLY: 'price_m', STRIPE_PRICE_DIAMOND: 'price_d' });
  assert.deepEqual(publicBilling(cfg).plans, ['monthly']);
  cfg.diamondReady = true;
  assert.deepEqual(publicBilling(cfg).plans, ['monthly', 'diamond']);
});
