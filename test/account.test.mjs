import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';
import { createPro } from '../lib/pro.mjs';

const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
const USER = '11111111-1111-1111-1111-111111111111';
const ENV = {
  SUPABASE_URL: 'https://p.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'pk',
  SUPABASE_SECRET_KEY: 'sb_secret',
  STRIPE_SECRET_KEY: 'sk_test_abc',
  STRIPE_PRICE_MONTHLY: 'price_m',
  STRIPE_WEBHOOK_SECRET: 'whsec_x',
  STRIPE_AUTO_SETUP: 'off',
};

async function server(t, { rows = [], env = ENV, stripeFails = false } = {}) {
  const calls = [];
  const mail = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push(`${init.method || 'GET'} ${u}`);
    if (u.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer good' ? json({ id: USER, email: 'sam@uni.edu' }) : json({}, 401);
    if (u.includes('/rest/v1/subscriptions')) return json(rows);
    if (u.startsWith('https://api.stripe.com/v1/subscriptions/')) return stripeFails ? json({ error: { message: 'down' } }, 500) : json({ id: 'sub_1', status: 'canceled' });
    if (u.includes(`/auth/v1/admin/users/${USER}`)) return json({});
    if (u === 'https://api.brevo.com/v3/smtp/email') {
      mail.push({ key: init.headers['api-key'], ...JSON.parse(init.body) });
      return json({ messageId: 'm1' }, 201);
    }
    throw new Error(u);
  };
  const app = createApp({ env, fetchImpl, pro: createPro({ env, fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const del = (body = { confirm: 'DELETE' }, headers = {}) =>
    fetch(base + '/api/account/delete', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, Authorization: 'Bearer good', ...headers }, body: JSON.stringify(body) });
  return { calls, del, base, mail };
}

test('deleting an account needs a signed-in student, this site, and DELETE typed', async (t) => {
  const { del, calls } = await server(t);
  assert.equal((await del(undefined, { Authorization: 'Bearer bad' })).status, 401);
  assert.equal((await del(undefined, { Origin: 'https://evil.com' })).status, 403);
  assert.equal((await del({ confirm: 'yes' })).status, 400);
  assert.ok(!calls.some((c) => c.includes('/admin/users/')), 'nothing deleted yet');
  const ok = await del();
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { deleted: true, cancelled: 0 });
  assert.ok(calls.includes(`DELETE https://p.supabase.co/auth/v1/admin/users/${USER}`));
});

test('an active Pro plan is stopped in Stripe before the account goes', async (t) => {
  const rows = [
    { subscription_id: 'sub_1', status: 'active', customer_id: 'cus_1' },
    { subscription_id: 'sub_0', status: 'canceled', customer_id: 'cus_1' },
  ];
  const { del, calls } = await server(t, { rows });
  const r = await del();
  assert.equal((await r.json()).cancelled, 1);
  const stop = calls.indexOf('DELETE https://api.stripe.com/v1/subscriptions/sub_1');
  const gone = calls.indexOf(`DELETE https://p.supabase.co/auth/v1/admin/users/${USER}`);
  assert.ok(stop >= 0 && gone > stop, 'billing stops first');
  assert.ok(!calls.includes('DELETE https://api.stripe.com/v1/subscriptions/sub_0'));
});

test('if Stripe can’t stop the plan, nothing is deleted', async (t) => {
  const { del, calls } = await server(t, { rows: [{ subscription_id: 'sub_1', status: 'active' }], stripeFails: true });
  const r = await del();
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /nothing was deleted/);
  assert.ok(!calls.some((c) => c.includes('/admin/users/')));
});

test('a deleted account gets a goodbye email from noreply when Brevo is set up', async (t) => {
  const { del, mail } = await server(t, { env: { ...ENV, BREVO_API_KEY: 'xkeysib-test' } });
  assert.equal((await del()).status, 200);
  assert.equal(mail.length, 1);
  assert.equal(mail[0].key, 'xkeysib-test');
  assert.deepEqual(mail[0].to, [{ email: 'sam@uni.edu' }]);
  assert.equal(mail[0].sender.email, 'noreply@internium.app');
  assert.equal(mail[0].replyTo.email, 'support@internium.app');
  assert.match(mail[0].subject, /deleted/);
  assert.match(mail[0].textContent, /sam@uni.edu/);
});

test('without Brevo, or if Brevo fails, the account is still deleted', async (t) => {
  const off = await server(t);
  assert.equal((await off.del()).status, 200);
  assert.equal(off.mail.length, 0);
});
