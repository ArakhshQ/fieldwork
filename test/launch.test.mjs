// Launch (12 Dec 2026): the student pilot is closed, and Local Scout on Home is voice first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createApp } from '../server.mjs';
import { createPro } from '../lib/pro.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret', ADMIN_EMAILS: 'owner@internium.app' };
const SAM = '11111111-2222-3333-4444-555555555555';
const day = 86400000;

// A student who joined the pilot before it closed.
function world({ endsAt }) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    calls.push(u.pathname);
    if (u.pathname === '/auth/v1/user') {
      const t = init.headers.Authorization.slice(7);
      return t === 'owner' ? json({ id: 'u-owner', email: 'owner@internium.app' }) : t === 'student' ? json({ id: SAM, email: 'sam@gmail.com' }) : json({}, 401);
    }
    if (u.pathname === '/rest/v1/subscriptions') return json([]);
    if (u.pathname === '/rest/v1/pilot_members') return json([{ used: 100, allowance: 500, bonus: 500, ends_at: endsAt, asked_at: null, feedback_at: null, rated: [] }]);
    if (u.pathname === '/rest/v1/rpc/join_my_school') return json(null);
    if (u.pathname === '/rest/v1/rpc/admin_ai_costs') return json([{ tool: 'scout', students: 2, uses: 3, usd: 2.4, highest: 1.1 }]);
    if (u.pathname === '/rest/v1/rpc/admin_pilots')
      return json({ members: [{ email: 'sam@gmail.com', joined_at: '2026-12-01', ends_at: endsAt, used: 100, allowance: 500, usd: 0.8 }, { email: 'old@gmail.com', joined_at: '2026-10-01', ends_at: '2026-11-01T00:00:00Z', used: 5, allowance: 500, usd: 0.1 }] });
    if (u.pathname.startsWith('/rest/v1/rpc/')) return json(null);
    throw new Error('unexpected ' + u.pathname);
  };
  return { fetchImpl, calls };
}

test('the pilot is closed: no pop-up, no Pilot card, no join or feedback routes', async (t) => {
  assert.ok(!existsSync(new URL('../public/js/pilot.js', import.meta.url)));
  assert.ok(!existsSync(new URL('../lib/pilot.mjs', import.meta.url)));
  const html = read('public/index.html');
  for (const id of ['plan-pilot', 'home-pilot', 'top-plan']) assert.ok(!html.includes(`id="${id}"`), id);
  assert.ok(!/pilot\.js/.test(read('public/js/main.js') + read('public/js/studio.js') + read('public/js/connect.js')));

  const end = new Date(Date.now() + 10 * day).toISOString();
  const w = world({ endsAt: end });
  const app = createApp({ env: ENV, fetchImpl: w.fetchImpl, pro: createPro({ env: ENV, fetchImpl: w.fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const origin = { Origin: base, 'Content-Type': 'application/json' };
  assert.notEqual((await fetch(`${base}/api/pilot/open`)).status, 200);
  const join = await fetch(`${base}/api/pilot/join`, { method: 'POST', headers: { ...origin, Authorization: 'Bearer student' }, body: '{"open":true}' });
  assert.notEqual(join.status, 200);
  assert.ok(!w.calls.some((p) => /join_open_pilot|join_pilot/.test(p)), 'nobody can join');

  // The owner's AI costs tab: the real costs, and only students whose pilot credits haven't ended.
  assert.equal((await fetch(`${base}/api/admin/costs`, { headers: { Authorization: 'Bearer student' } })).status, 403);
  const costs = await fetch(`${base}/api/admin/costs`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json());
  assert.equal(costs.costs[0].tool, 'scout');
  assert.deepEqual(costs.members.map((m) => m.email), ['sam@gmail.com']);
  assert.notEqual((await fetch(`${base}/api/admin/pilots`, { method: 'POST', headers: { ...origin, Authorization: 'Bearer owner' }, body: '{"name":"x"}' })).status, 201);
});

test('students who already joined keep their pilot credits until the end date, then are on Free', async () => {
  const req = { headers: { authorization: 'Bearer student' } };
  let w = world({ endsAt: new Date(Date.now() + 10 * day).toISOString() });
  const who = await createPro({ env: ENV, fetchImpl: w.fetchImpl }).identify(req);
  assert.equal(who.kind, 'pilot');
  assert.equal(who.pilot.credits, 400);
  w = world({ endsAt: new Date(Date.now() - day).toISOString() });
  const after = await createPro({ env: ENV, fetchImpl: w.fetchImpl }).identify(req);
  assert.equal(after.plan, 'free');
});

test('Local Scout on Home is one big microphone, with typing one tap away on Discover', () => {
  const home = read('public/js/home.js');
  assert.ok(home.includes("'scout-mic'") && home.includes('scout-wave'), 'the microphone and its sound wave');
  assert.ok(!home.includes('home-scout-form'), 'no typed form on Home');
  assert.ok(home.includes("'Prefer to type?'") && home.includes('openScoutFor('), 'typing opens Local Scout on Discover');
  assert.ok(/s === 'off'\) return typeIt\(\)/.test(home), 'where voice can’t work, the button opens typing');
  assert.ok(read('public/js/voice.js').includes("'voice-wave'"), 'the listening view has the wave too');
  const css = read('public/style.css');
  assert.ok(css.includes('.scout-mic {') && /prefers-reduced-motion: reduce\) \{\s*\.scout-wave span/.test(css), 'still for people who turn motion off');
});
