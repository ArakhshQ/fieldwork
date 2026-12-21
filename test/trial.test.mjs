// The free trial (supabase/025_trial.sql): every new account has Pro for its first three days.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPro, TRIAL } from '../lib/pro.mjs';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const ENV = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', SUPABASE_SECRET_KEY: 'sk' };

function fake({ createdAt, trial = null, subs = [] } = {}) {
  const calls = [];
  let row = trial;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ u, init });
    if (u.endsWith('/auth/v1/user')) return json({ id: 'u-1', email: 'new@uni.edu', created_at: createdAt });
    if (u.includes('/rest/v1/subscriptions')) return json(subs);
    if (u.includes('/rest/v1/pilot_members')) return json([]);
    if (u.includes('/rest/v1/trial_members')) return json(row ? [row] : []);
    if (u.includes('/rpc/join_my_school')) return json(null);
    if (u.includes('/rpc/start_trial')) {
      const b = JSON.parse(init.body);
      row = { used: 0, allowance: b.p_credits, ends_at: new Date(Date.parse(createdAt) + b.p_days * 86400000).toISOString() };
      return json(row);
    }
    if (u.includes('/rpc/consume_trial_credits')) return json([{ allowed: true, remaining: 114 }]);
    return json(null);
  };
  return { fetchImpl, calls };
}
const req = { headers: { authorization: 'Bearer jwt' } };

test('a new account starts a three-day Pro trial with its own credits', async () => {
  const createdAt = new Date(NOW - 3600000).toISOString();
  const { fetchImpl, calls } = fake({ createdAt });
  const pro = createPro({ env: ENV, fetchImpl, now: () => NOW });
  const who = await pro.identify(req);
  assert.equal(who.kind, 'trial');
  assert.equal(who.plan, 'pro', 'every Pro check holds during the trial');
  assert.equal(who.trial.cap, TRIAL.credits);
  assert.equal(who.trial.days, 3);
  assert.equal(who.trial.endsAt, new Date(Date.parse(createdAt) + 3 * 86400000).toISOString(), 'counted from sign-up');
  const start = calls.find((c) => c.u.includes('/rpc/start_trial'));
  assert.equal(start.init.headers.Authorization, 'Bearer sk', 'only the server can start a trial');
  assert.deepEqual(await pro.remaining(who), { credits: TRIAL.credits, cap: TRIAL.credits });
  assert.deepEqual(await pro.consume(who, 'scout'), { ok: true, remaining: 114 });
  assert.ok(calls.some((c) => c.u.includes('/rpc/consume_trial_credits') && c.init.headers.Authorization === 'Bearer jwt'), 'spent with the student’s own session');
});

test('older accounts, ended trials and spent credits are on Free', async () => {
  const old = fake({ createdAt: new Date(NOW - 4 * 86400000).toISOString() });
  const a = await createPro({ env: ENV, fetchImpl: old.fetchImpl, now: () => NOW }).identify(req);
  assert.equal(a.plan, 'free');
  assert.ok(!old.calls.some((c) => c.u.includes('/rpc/start_trial')), 'no trial is started for an old account');

  const ended = fake({ createdAt: new Date(NOW - 4 * 86400000).toISOString(), trial: { used: 0, allowance: 150, ends_at: new Date(NOW - 1000).toISOString() } });
  assert.equal((await createPro({ env: ENV, fetchImpl: ended.fetchImpl, now: () => NOW }).identify(req)).plan, 'free');

  const spent = fake({ createdAt: new Date(NOW - 3600000).toISOString(), trial: { used: 149, allowance: 150, ends_at: new Date(NOW + 86400000).toISOString() } });
  assert.equal((await createPro({ env: ENV, fetchImpl: spent.fetchImpl, now: () => NOW }).identify(req)).plan, 'free');
});

test('a paying subscriber is a subscriber, and TRIAL_DAYS=0 turns the trial off', async () => {
  const createdAt = new Date(NOW - 3600000).toISOString();
  const paid = fake({ createdAt, subs: [{ status: 'active', plan: 'pro', current_period_end: null }] });
  assert.equal((await createPro({ env: ENV, fetchImpl: paid.fetchImpl, now: () => NOW }).identify(req)).kind, 'subscriber');

  const off = fake({ createdAt });
  assert.equal((await createPro({ env: { ...ENV, TRIAL_DAYS: '0' }, fetchImpl: off.fetchImpl, now: () => NOW }).identify(req)).plan, 'free');
  assert.ok(!off.calls.some((c) => c.u.includes('/rpc/start_trial')));
});

test('the trial SQL keeps starting and refunding to the server', () => {
  const sql = readFileSync(new URL('../supabase/025_trial.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes("'start_trial(uuid, integer, integer)', 'refund_trial_credits(uuid, text)'"));
  assert.ok(sql.includes('revoke all on public.trial_members from anon, authenticated'));
  assert.ok(sql.includes('grant execute on function public.consume_trial_credits(text) to authenticated'));
  assert.match(sql, /on delete cascade/, 'deleting an account deletes its trial');
});
