// The student pilot (lib/pilot.mjs): joining, credits, the feedback email and the form.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server.mjs';
import { createPro } from '../lib/pro.mjs';
import { createAi } from '../lib/ai.mjs';
import { feedbackEmail, toolFor } from '../lib/pilot.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const NOW = Date.UTC(2027, 0, 10, 12);

/** Supabase, Claude and Brevo stand-ins. `member` is the student's pilot_members row, or null. */
async function site(t, { member = null, rpc = {}, brevo = 201, env: more = {} } = {}) {
  const calls = [];
  const mails = [];
  const state = { member };
  const fetchImpl = async (url, init = {}) => {
    url = String(url);
    const body = init.body ? JSON.parse(init.body) : {};
    if (url === 'https://api.brevo.com/v3/smtp/email') {
      mails.push(body);
      return json({}, brevo);
    }
    if (url.includes('api.anthropic.com')) return json({ content: [{ type: 'text', text: '{"ask":"Dear Dr. Lee","email":{"subject":"Letter","body":"Dear Dr. Lee, could you write me a letter? Thank you so much."},"brag":[]}' }], usage: { input_tokens: 1000, output_tokens: 1000 } });
    if (url.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer good' ? json({ id: 'u1', email: 'sam@state.edu' }) : json({}, 401);
    if (url.includes('/rest/v1/subscriptions')) return json([]);
    if (url.includes('/rest/v1/pilot_members')) return json(state.member ? [state.member] : []);
    const name = url.split('/rpc/')[1];
    calls.push([name, body, init.headers.Authorization]);
    if (name in rpc) return json(typeof rpc[name] === 'function' ? rpc[name](body) : rpc[name]);
    if (name === 'consume_pilot_credits') return json([{ allowed: true, remaining: 495 }]);
    if (name === 'join_my_school') return json(null);
    return new Response(null, { status: 204 });
  };
  const env = { ANTHROPIC_API_KEY: 'k', SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret', SITE_URL: 'https://internium.app', BREVO_API_KEY: 'b', ...more };
  const app = createApp({ env, fetchImpl, clock: () => NOW, pro: createPro({ env, fetchImpl, now: () => NOW }), ai: createAi({ apiKey: 'k', fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  return {
    calls,
    mails,
    state,
    post: (path, body, token = 'good', origin = base) =>
      fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Origin: origin }, body: JSON.stringify(body) }),
    status: () => fetch(base + '/api/pro/status', { headers: { Authorization: 'Bearer good' } }).then((r) => r.json()),
    settled: () => new Promise((r) => setTimeout(r, 60)),
  };
}
const MEMBER = { used: 100, allowance: 500, bonus: 500, ends_at: '2027-02-01T00:00:00Z', asked_at: null, feedback_at: null, rated: [] };
const LETTER = { recommender: 'Dr. Lee' };
const ANSWERS = { missing: 'very', best: 'Local Scout found me two places', problem: 'The coach was a bit slow', price: '11to19', contact: true };

test('a pilot student has Pro with their own credits, until it ends or runs out', async (t) => {
  const s = await site(t, { member: { ...MEMBER } });
  const st = await s.status();
  assert.equal(st.plan, 'pro');
  assert.deepEqual(st.remaining, { credits: 400, cap: 500 });
  assert.equal(st.pilot.feedback, false);
  assert.equal(st.scout.per, 'week');
  s.state.member = { ...MEMBER, ends_at: '2027-01-09T00:00:00Z' };
  assert.equal((await s.status()).plan, 'free', 'the end date passed');
  s.state.member = { ...MEMBER, used: 1000, allowance: 1000, feedback_at: '2027-01-05' };
  const done = await s.status();
  assert.equal(done.plan, 'free', 'all credits spent: the free tools are back');
  assert.equal(done.scout.per, 'month');
});

test('using a tool spends pilot credits with the student’s own sign-in and notes the tool', async (t) => {
  const s = await site(t, { member: { ...MEMBER }, rpc: { pilot_used: { email: false } } });
  await s.post('/api/pro/interview/answer', { question: 'Why us?', answer: 'Because I like labs.', role: 'Intern' });
  await s.settled();
  assert.deepEqual(s.calls.find((c) => c[0] === 'consume_pilot_credits').slice(1), [{ p_action: 'chat' }, 'Bearer good']);
  assert.deepEqual(s.calls.find((c) => c[0] === 'pilot_used').slice(1), [{ p_user: 'u1', p_feature: 'Interview practice' }, 'Bearer secret']);
  assert.equal(s.mails.length, 0);
});

test('the feedback email goes out when the database says so, from info@, and is retried if it fails', async (t) => {
  const rpc = { pilot_used: { email: true, bonus: 500, total: 1000 } };
  const ok = await site(t, { member: { ...MEMBER }, rpc });
  const r = await ok.post('/api/pro/interview/answer', { question: 'Why us?', answer: 'Because I like labs.', role: 'Intern' });
  assert.equal(r.status, 200);
  await ok.settled();
  assert.equal(ok.mails.length, 1);
  const m = ok.mails[0];
  assert.equal(m.sender.email, 'info@internium.app');
  assert.equal(m.replyTo.email, 'info@internium.app');
  assert.deepEqual(m.to, [{ email: 'sam@state.edu' }]);
  assert.match(m.htmlContent, /href="https:\/\/internium\.app\/#feedback"/);
  assert.match(m.textContent, /500 more AI credits/);
  assert.ok(!ok.calls.some((c) => c[0] === 'pilot_email_failed'));

  const bad = await site(t, { member: { ...MEMBER }, rpc, brevo: 400 });
  await bad.post('/api/pro/interview/answer', { question: 'Why us?', answer: 'Because I like labs.', role: 'Intern' });
  await bad.settled();
  assert.ok(bad.calls.some((c) => c[0] === 'pilot_email_failed'));
});

test('out of credits: the form is offered once, then a plain thank-you', async (t) => {
  const rpc = { consume_pilot_credits: [{ allowed: false, remaining: 3 }] };
  const s = await site(t, { member: { ...MEMBER, used: 497 }, rpc });
  const r = await s.post('/api/pro/letter', LETTER);
  assert.equal(r.status, 429);
  const b = await r.json();
  assert.equal(b.code, 'pilot_feedback');
  assert.match(b.error, /3 credits left.*Send us your feedback to get 500 more/);
  s.state.member = { ...MEMBER, used: 997, allowance: 1000, feedback_at: '2027-01-05' };
  const after = await (await s.post('/api/pro/letter', LETTER)).json();
  assert.equal(after.code, 'pro_limit');
  assert.ok(!/1st/.test(after.error), 'pilot credits don’t refill');
});

test('joining: the code is checked by the database and can’t be guessed', async (t) => {
  const s = await site(t, { rpc: { join_pilot: (b) => (b.p_code === '7F3A-90C2' ? { ok: true } : b.p_code === 'FULL' ? { ok: false, reason: 'full' } : { ok: false, reason: 'code' }) } });
  assert.equal((await s.post('/api/pilot/join', { code: '7F3A-90C2' }, 'bad')).status, 401);
  assert.equal((await s.post('/api/pilot/join', { code: '7F3A-90C2' }, 'good', 'https://evil.test')).status, 403);
  assert.equal((await s.post('/api/pilot/join', { code: '7F3A-90C2' })).status, 200);
  assert.deepEqual(s.calls.at(-1).slice(1), [{ p_user: 'u1', p_code: '7F3A-90C2' }, 'Bearer secret']);
  const full = await s.post('/api/pilot/join', { code: 'FULL' });
  assert.equal(full.status, 409);
  assert.match((await full.json()).error, /full/);
  for (let i = 0; i < 10; i++) assert.equal((await s.post('/api/pilot/join', { code: `no${i}` })).status, 409);
  assert.equal((await s.post('/api/pilot/join', { code: '7F3A-90C2' })).status, 429);
});

test('the form needs real answers, and is accepted once', async (t) => {
  let sent = 0;
  const s = await site(t, { member: { ...MEMBER }, rpc: { submit_pilot_feedback: () => (sent++ ? { ok: false, reason: 'already' } : { ok: true, added: 500 }), pilot_quick: true } });
  for (const bad of [{ missing: '' }, { best: 'ok' }, { problem: '          ' }, { price: '$1' }]) assert.equal((await s.post('/api/pilot/feedback', { ...ANSWERS, ...bad })).status, 400);
  assert.equal(sent, 0);
  assert.deepEqual(await (await s.post('/api/pilot/feedback', { ...ANSWERS, extra: 'x' })).json(), { ok: true, added: 500 });
  assert.deepEqual(s.calls.at(-1)[1], { p_user: 'u1', p_answers: ANSWERS });
  assert.equal((await s.post('/api/pilot/feedback', ANSWERS)).status, 409);
  assert.equal((await s.post('/api/pilot/quick', { tool: 'scout', useful: 'yes' })).status, 400);
  assert.equal((await s.post('/api/pilot/quick', { tool: 'scout', useful: false, note: 'Too far away' })).status, 200);
});

test('the admin page makes pilots and shows the exact email; students can’t open it', async (t) => {
  const s = await site(t, { env: { ADMIN_EMAILS: 'owner@internium.app' } });
  assert.notEqual((await s.post('/api/admin/pilots', { name: 'x' })).status, 201);
  const mail = feedbackEmail({ to: 'a@b.edu', bonus: 500, total: 1000, site: 'https://internium.app' });
  assert.match(mail.footer, /one email because you joined/);
  assert.ok(!/500/.test(JSON.stringify(feedbackEmail({ to: 'a@b.edu', bonus: 0, total: 500, site: 'https://x.test' }).paragraphs)), 'no reward is promised when there is none');
});

test('every Pro tool except the résumé import counts as a tool', async () => {
  const routes = await readFile(new URL('../lib/pro-routes.mjs', import.meta.url), 'utf8');
  const paths = [...routes.slice(0, routes.indexOf('const PRO_ERRORS')).matchAll(/'(\/api\/pro\/[^']+)'/g)].map((m) => m[1]);
  assert.ok(paths.length > 12);
  for (const p of paths) assert.equal(!!toolFor(p), p !== '/api/pro/resume-import', p);
});
