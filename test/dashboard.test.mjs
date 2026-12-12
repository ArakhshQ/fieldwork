import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server.mjs';
import { createAdmin } from '../lib/admin.mjs';
import { createPro } from '../lib/pro.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ENV = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_PUBLISHABLE_KEY: 'pub',
  SUPABASE_SECRET_KEY: 'secret',
  ADMIN_EMAILS: 'owner@internium.app',
  STRIPE_SECRET_KEY: 'rk_live_abc123',
  STRIPE_AUTO_SETUP: 'off',
};
const SAM = '11111111-2222-3333-4444-555555555555';

// Supabase and Stripe stand-ins for the dashboard and the feedback form.
function world() {
  const feedback = [];
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    const body = init.body && typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : undefined;
    calls.push([init.method || 'GET', u.host + u.pathname + u.search, body]);
    if (u.host === 'api.stripe.com') {
      assert.equal(u.pathname, '/v1/checkout/sessions');
      return json({
        has_more: false,
        data: [
          { id: 'cs_1', created: 1765500000, status: 'expired', payment_status: 'unpaid', amount_total: 2500, currency: 'usd', client_reference_id: SAM, metadata: { app: 'fieldwork', plan: 'monthly', user_id: SAM } },
          { id: 'cs_2', created: 1765400000, status: 'complete', payment_status: 'paid', amount_total: 2500, currency: 'usd', client_reference_id: SAM, metadata: { app: 'fieldwork', plan: 'monthly' } },
          { id: 'cs_other', created: 1765300000, status: 'complete', payment_status: 'paid', amount_total: 900, currency: 'usd', metadata: { app: 'readily' } },
        ],
      });
    }
    if (u.pathname === '/auth/v1/user') {
      const t = init.headers.Authorization.slice(7);
      return t === 'owner' ? json({ id: 'u-owner', email: 'owner@internium.app' }) : t === 'student' ? json({ id: SAM, email: 'sam@gmail.com' }) : json({}, 401);
    }
    assert.equal(init.headers.Authorization, 'Bearer secret');
    if (u.pathname === '/rest/v1/rpc/admin_people') return json([{ id: SAM, email: 'sam@gmail.com', created_at: '2026-12-11T10:00:00Z', ai_uses: 3, tools: { connect: 3 } }]);
    if (u.pathname === '/rest/v1/rpc/admin_activity')
      return json({ events: [{ user_id: SAM, email: 'sam@gmail.com', at: '2026-12-11T10:00:00Z', kind: 'signup', detail: 'email' }], daily: [{ day: '2026-12-11', signups: 1, active: 1, ai: 3 }], user: body.p_user || null });
    if (u.pathname === '/rest/v1/rpc/admin_feedback') return json(feedback);
    if (u.pathname === '/rest/v1/rpc/admin_pilots') return json({ pilots: [], members: [], feedback: [{ kind: 'full', answers: {} }] });
    if (u.pathname === '/rest/v1/rpc/admin_feedback_status') {
      feedback.find((f) => f.id === body.p_id).status = body.p_status;
      return json(null);
    }
    if (u.pathname === '/rest/v1/rpc/submit_site_feedback') {
      feedback.push({ id: feedback.length + 1, user_id: body.p_user, email: body.p_email, kind: body.p_kind, message: body.p_message, page: body.p_page, status: 'new' });
      return json(feedback.length);
    }
    if (u.pathname === '/rest/v1/rpc/touch_active') return json(null);
    throw new Error('unexpected ' + u.pathname);
  };
  return { fetchImpl, feedback, calls };
}

async function start(t, env = ENV) {
  const w = world();
  const app = createApp({ env, fetchImpl: w.fetchImpl, pro: createPro({ env, fetchImpl: w.fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const call = (path, { method = 'GET', body, token = 'owner', headers = {} } = {}) =>
    fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { call, ...w };
}

test('the dashboard lists students, what they did and their Stripe checkouts, for the owner only', async (t) => {
  const { call } = await start(t);
  assert.equal((await call('/api/admin/people', { token: 'student' })).status, 403);
  const res = await call('/api/admin/people');
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.people[0].email, 'sam@gmail.com');
  assert.equal(d.activity.daily[0].signups, 1);
  assert.equal(d.checkouts.length, 2, 'only Internium’s checkouts, not another app’s on the same Stripe account');
  assert.deepEqual(d.checkouts.map((c) => [c.status, c.paid, c.amount, c.plan, c.user_id]), [['expired', false, 25, 'monthly', SAM], ['complete', true, 25, 'monthly', SAM]]);
  const one = await call(`/api/admin/people/${SAM}`).then((r) => r.json());
  assert.equal(one.user, SAM, 'one student’s own timeline');
});

test('without Stripe the dashboard still loads, with no checkouts', async (t) => {
  const { call } = await start(t, { ...ENV, STRIPE_SECRET_KEY: '' });
  const d = await call('/api/admin/people').then((r) => r.json());
  assert.equal(d.checkouts, null);
  assert.equal(d.people.length, 1);
});

test('anyone can send feedback; a signed-in student’s goes with their account', async (t) => {
  const { call, feedback } = await start(t);
  let r = await call('/api/feedback', { method: 'POST', token: '', body: { kind: 'problem', message: 'The map is slow', email: 'kim@gmail.com', page: '#discover' } });
  assert.equal(r.status, 200);
  r = await call('/api/feedback', { method: 'POST', token: 'student', body: { kind: 'idea', message: 'Add a dark mode', email: 'typed@else.com' } });
  assert.equal(r.status, 200);
  assert.deepEqual(feedback.map((f) => [f.kind, f.user_id, f.email, f.page]), [['problem', null, 'kim@gmail.com', '#discover'], ['idea', SAM, 'sam@gmail.com', '']]);
  assert.equal((await call('/api/feedback', { method: 'POST', token: '', body: { message: 'x' } })).status, 400, 'needs a few words');
  assert.equal((await call('/api/feedback', { method: 'POST', token: '', body: { message: 'Hello there', email: 'not-an-email' } })).status, 400);
  assert.equal((await call('/api/feedback', { method: 'POST', token: '', body: { message: 'Hello', kind: 'weird' } })).status, 200);
  assert.equal(feedback.at(-1).kind, 'other');
  assert.equal((await call('/api/feedback', { method: 'POST', token: '', body: { message: 'Hello' }, headers: { Origin: 'https://evil.example' } })).status, 403);

  // The owner sees it and can mark it done.
  const list = await call('/api/admin/feedback').then((x) => x.json());
  assert.equal(list.site.length, 3);
  assert.equal(list.pilot.length, 1, 'pilot answers come along');
  assert.equal((await call('/api/admin/feedback/1', { method: 'PATCH', body: { status: 'done' } })).status, 200);
  assert.equal(feedback[0].status, 'done');
  assert.equal((await call('/api/admin/feedback/1', { method: 'PATCH', body: { status: 'deleted' } })).status, 400);
});

test('feedback is limited to 8 an hour from one sender', async (t) => {
  const { call } = await start(t);
  for (let i = 0; i < 8; i++) assert.equal((await call('/api/feedback', { method: 'POST', token: 'student', body: { message: `Note ${i}` } })).status, 200);
  assert.equal((await call('/api/feedback', { method: 'POST', token: 'student', body: { message: 'One more' } })).status, 429);
});

test('a student opening Internium is noted at most once every 30 minutes', async () => {
  const w = world();
  let now = Date.parse('2026-12-12T10:00:00Z');
  const admin = createAdmin({ env: ENV, fetchImpl: w.fetchImpl, clock: () => now });
  admin.touch(SAM);
  admin.touch(SAM);
  admin.touch('code:abc'); // a preview code is not an account
  now += 31 * 60000;
  admin.touch(SAM);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(w.calls.filter((c) => c[1].endsWith('/rpc/touch_active')).length, 2);
});

test('sign-in takes the emailed code at any length Supabase sends, and suggests a Gmail address', () => {
  const profile = readFileSync(new URL('../public/js/profile.js', import.meta.url), 'utf8');
  const store = readFileSync(new URL('../public/js/store.js', import.meta.url), 'utf8');
  assert.ok(!/6-digit/.test(profile + store), 'no screen promises a 6-digit code');
  assert.ok(profile.includes("pattern: '[0-9 ]{6,14}'"));
  assert.ok(!profile.includes('school.edu'));
  assert.ok(profile.includes("placeholder: 'you@gmail.com'"));
  const pattern = /^[0-9 ]{6,14}$/;
  for (const code of ['123456', '123456789', '123 456 789', '1234567890']) assert.ok(pattern.test(code), code);
  assert.ok(!pattern.test('12345'));
});

test('020 keeps the dashboard functions for the server only', () => {
  const sql = readFileSync(new URL('../supabase/020_admin_dashboard.sql', import.meta.url), 'utf8');
  for (const f of ['touch_active(uuid)', 'submit_site_feedback(uuid, text, text, text, text)', 'admin_feedback_status(bigint, text)', 'admin_feedback()', 'admin_people(integer)', 'admin_activity(integer, uuid)'])
    assert.ok(sql.includes(`'${f}'`), f);
  assert.ok(sql.includes("revoke all on function public.' || f || ' from public, anon, authenticated"));
  assert.ok(sql.includes('revoke all on public.site_feedback from anon, authenticated'));
  assert.ok(sql.includes('revoke all on public.active_days from anon, authenticated'));
  const privacy = readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');
  assert.ok(privacy.includes('which days you opened Internium') && privacy.includes('whether you started a Pro checkout'));
});
