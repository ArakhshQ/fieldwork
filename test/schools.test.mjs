import test from 'node:test';
import assert from 'node:assert/strict';
import { createAi } from '../lib/ai.mjs';
import { createApp } from '../server.mjs';
import { createPro, CREDIT_COST } from '../lib/pro.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const SCHOOL = { id: 'school-1', name: 'Dartmouth College', role: 'student', plan: 'pilot', active: true, endsOn: '2027-06-30', studentCredits: 300 };

function world({ school = SCHOOL, allowed = true } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    url = String(url);
    calls.push([url, init]);
    if (url.includes('api.anthropic.com'))
      return json({ content: [{ type: 'text', text: JSON.stringify({ subject: 'Summer help?', body: 'Hello, I am a student who would love to help with your device testing this summer.' }) }], usage: { input_tokens: 1000, output_tokens: 200 } });
    if (url.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer student' ? json({ id: 'user-1' }) : json({}, 401);
    if (url.includes('/rest/v1/subscriptions')) return json([]);
    if (url.endsWith('/rpc/join_my_school')) return json(school);
    if (url.endsWith('/rpc/consume_school_credits')) return json([{ allowed, remaining: allowed ? 290 : 5 }]);
    if (url.endsWith('/rpc/refund_school_credits')) return new Response(null, { status: 204 });
    if (url.includes('/rest/v1/ai_usage')) return json([{ action: 'credits', count: 10 }]);
    if (url.endsWith('/rest/v1/school_inquiries')) return new Response(null, { status: 201 });
    throw new Error('unexpected ' + url);
  };
  return { fetchImpl, calls };
}

async function start(t, opts = {}, env = {}) {
  const w = world(opts);
  const fullEnv = { ANTHROPIC_API_KEY: 'k', SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret', ...env };
  const app = createApp({ env: fullEnv, fetchImpl: w.fetchImpl, pro: createPro({ env: fullEnv, fetchImpl: w.fetchImpl }), ai: createAi({ apiKey: 'k', fetchImpl: w.fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  return { base: `http://127.0.0.1:${app.address().port}`, calls: w.calls };
}

const emailBody = { org: 'Charles River Hub', why: 'Hosts interns', wishes: { city: 'Cambridge', state: 'MA', field: 'devices' } };
const post = (base, path, body, token = 'student') =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

test('students at a school with a plan get Pro, paid from the school’s credits', async (t) => {
  const { base, calls } = await start(t);
  const status = await fetch(base + '/api/pro/status', { headers: { Authorization: 'Bearer student' } }).then((r) => r.json());
  assert.equal(status.plan, 'pro');
  assert.equal(status.school.name, 'Dartmouth College');
  assert.deepEqual(status.remaining, { credits: 290, cap: 300 }, 'the school’s monthly allowance per student');

  const res = await post(base, '/api/pro/local-email', emailBody);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).remaining, 290);
  const spend = calls.find(([u]) => u.endsWith('/rpc/consume_school_credits'));
  assert.equal(spend[1].headers.Authorization, 'Bearer student', 'credits are spent as the student, so the database checks their school');
  assert.deepEqual(JSON.parse(spend[1].body), { p_action: 'email' });
});

test('a school’s credits running out says so plainly', async (t) => {
  const { base } = await start(t, { allowed: false });
  const res = await post(base, '/api/pro/local-email', emailBody);
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /from your school/);
});

test('a school that is full or has ended leaves the student on Free', async (t) => {
  const { base } = await start(t, { school: { id: 'school-1', name: 'Dartmouth College', full: true } });
  const status = await fetch(base + '/api/pro/status', { headers: { Authorization: 'Bearer student' } }).then((r) => r.json());
  assert.equal(status.plan, 'free');
  assert.deepEqual(status.school, { name: 'Dartmouth College', full: true, active: false });
  assert.equal((await post(base, '/api/pro/local-email', emailBody)).status, 402);
});

test('failed school runs give the credits back with the server key', async (t) => {
  const w = world();
  const env = { SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret' };
  const pro = createPro({ env, fetchImpl: w.fetchImpl });
  const who = await pro.identify({ headers: { authorization: 'Bearer student' } });
  assert.equal(who.kind, 'school');
  await pro.refund(who, 'scout');
  const [, init] = w.calls.find(([u]) => u.endsWith('/rpc/refund_school_credits'));
  assert.equal(init.headers.Authorization, 'Bearer secret');
  assert.deepEqual(JSON.parse(init.body), { p_user: 'user-1', p_action: 'scout' });
  assert.equal(CREDIT_COST.scout, 90);
});

test('pilot requests from the For Schools page are checked and saved', async (t) => {
  const { base, calls } = await start(t, {}, { SCHOOLS_CONTACT_EMAIL: 'schools@fieldwork.test' });
  const send = (body, headers = {}) =>
    fetch(base + '/api/schools/inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await send({ name: 'Ann', email: 'nope', school: 'Dartmouth' })).status, 400);
  assert.equal((await send({ name: 'Ann', email: 'ann@dartmouth.edu', school: '' })).status, 400);
  assert.equal((await send({ name: 'Ann', email: 'ann@dartmouth.edu', school: 'Dartmouth' }, { Origin: 'https://evil.test' })).status, 403);
  const before = calls.length;
  assert.equal((await send({ name: 'Bot', email: 'b@b.co', school: 'X', website: 'spam.example' })).status, 200);
  assert.equal(calls.length, before, 'the hidden field catches bots without saving');
  const ok = await send({ name: 'Ann Lee', email: 'ann@dartmouth.edu', school: 'Dartmouth College', role: 'Career center', students: '4,000', message: 'Spring pilot?' });
  assert.equal(ok.status, 200);
  const [, init] = calls.find(([u]) => u.endsWith('/rest/v1/school_inquiries'));
  assert.equal(init.headers.Authorization, 'Bearer secret');
  assert.deepEqual(JSON.parse(init.body), { name: 'Ann Lee', email: 'ann@dartmouth.edu', school: 'Dartmouth College', role: 'Career center', students: '4,000', message: 'Spring pilot?' });
  const config = await fetch(base + '/api/config').then((r) => r.json());
  assert.deepEqual(config.schools, { email: 'schools@fieldwork.test' });
});

test('the For Schools page is served', async (t) => {
  const { base } = await start(t);
  const res = await fetch(base + '/schools');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Internium for Schools/);
});

test('custom plans cost more than the fixed plan of the same size, and add-ons add up', async () => {
  const { customQuote, fixedQuote, FIXED, BUNDLES } = await import('../public/js/school-pricing.js');
  assert(customQuote({ students: 100 }).perYear > FIXED.department.price, 'custom 100 costs more than Department');
  assert(customQuote({ students: 500 }).perYear > FIXED.campus.price, 'custom 500 costs more than Campus');
  assert.equal(customQuote({ students: 1000 }).perYear, 12000);
  // The price only grows with size, and the price per student drops.
  let last = 0;
  for (let n = 100; n <= 50000; n += n < 10000 ? 50 : 500) {
    const q = customQuote({ students: n });
    assert(q.perYear > last, `price grows at ${n}`);
    last = q.perYear;
  }
  assert(customQuote({ students: 50000 }).perYear / 50000 < customQuote({ students: 1000 }).perYear / 1000);
  // Out-of-range sizes snap into range.
  assert.equal(customQuote({ students: 20 }).students, 100);
  assert.equal(customQuote({ students: 99999 }).students, 50000);
  // Add-ons and the two-year discount.
  const q = customQuote({ students: 1000, small: 1, large: 1, launch: true, years: 2 });
  assert.equal(q.perYear, Math.round((12000 + 2000 + 9500 + 750) * 0.9));
  assert.equal(q.total, q.perYear * 2);
  assert.equal(q.pool, customQuote({ students: 1000 }).pool + 60000);
  assert.deepEqual(fixedQuote('campus', { small: 2 }), { perYear: 6000 + 2 * BUNDLES.small.price, pool: 20000 + 20000 });
  // Even with every AI credit used every month, each size keeps a margin of at least 40%
  // after a 5% + $0.50 payment fee (1 credit ≈ $0.01).
  for (const n of [100, 250, 500, 1000, 2000, 3000, 5000, 10000, 25000, 50000]) {
    const c = customQuote({ students: n });
    const worst = c.perYear - (c.perYear * 0.05 + 0.5) - c.pool * 0.01 * 12;
    assert(worst / c.perYear >= 0.4, `margin at ${n}: ${(worst / c.perYear).toFixed(2)}`);
  }
});

test('the plan builder is on the For Schools page', async (t) => {
  const { base } = await start(t);
  const html = await fetch(base + '/schools').then((r) => r.text());
  assert.match(html, /Build your own plan/);
  assert.match(html, /50,000 more credits a month/);
  const js = await fetch(base + '/js/school-pricing.js');
  assert.equal(js.status, 200);
});

test('the plan builder slider reaches every size in the request form', async () => {
  const { sliderToStudents, studentsToSlider, SLIDER_STEPS, CUSTOM_MAX } = await import('../public/js/school-pricing.js');
  assert.equal(sliderToStudents(0), 100);
  assert.equal(sliderToStudents(SLIDER_STEPS), CUSTOM_MAX);
  assert(CUSTOM_MAX > 25000, 'covers "Over 25,000" in the request form');
  let last = 0;
  for (let p = 0; p <= SLIDER_STEPS; p++) {
    const n = sliderToStudents(p);
    assert(n >= last, 'never goes backwards');
    last = n;
  }
  for (const n of [100, 750, 2400, 12000, 30000, 50000]) assert(Math.abs(sliderToStudents(studentsToSlider(n)) - n) / n < 0.02, `round trip ${n}`);
});
