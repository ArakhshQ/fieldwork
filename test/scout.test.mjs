import test from 'node:test';
import assert from 'node:assert/strict';
import { createAi } from '../lib/ai.mjs';
import { scoutWishes, parseDiscovery, checkPosting, checkContact, discoverRequest, runScout, BLOCKED } from '../lib/scout.mjs';
import { createApp } from '../server.mjs';
import { CREDITS, CREDIT_COST, createPro } from '../lib/pro.mjs';

const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const WISHES = scoutWishes({ city: 'Cambridge', state: 'MA', radius: 10, field: 'biomedical engineering', level: 'Junior', paidOnly: true });
const TODAY = '2026-11-29';

const PAGE_A =
  'Acme Medical Devices — Summer 2027 Engineering Intern. Location: Boston, MA (onsite). We are accepting applications now. Open to rising juniors and seniors in biomedical or mechanical engineering. Pay: $28 per hour. Apply by January 15, 2027 through our careers portal. Submit a résumé and a short cover letter. '.repeat(2);
const PAGE_CLOSED = 'Beacon Labs Research Intern. Boston, MA. This position has been filled and is no longer accepting applications. Thank you for your interest in Beacon Labs. '.repeat(3);
const PAGE_FAR = 'Rainier Bio Lab Intern, Seattle, WA. Paid internship at $25 per hour for undergraduates in bioengineering. Applications open now; apply online with your résumé. '.repeat(3);
const PAGE_ORG = 'Charles River Health Innovation Hub. We host student interns each summer. For internship questions email careers@crhub.org or call us. General inquiries info@crhub.org. '.repeat(3);

test('wishes need a place and a field; radius snaps to supported values', () => {
  assert.throws(() => scoutWishes({ city: '', state: 'MA', field: 'x' }), /city and state/);
  assert.throws(() => scoutWishes({ city: 'Boston', state: 'MA', field: '' }), /what kind/);
  const w = scoutWishes({ city: ' Boston ', state: 'Massachusetts', field: 'marketing', radius: 33, hours: 'weird' });
  assert.equal(w.state, 'MA');
  assert.equal(w.radius, 25);
  assert.equal(w.hours, 'either');
});

test('the search is localized to the student and keeps job boards out', () => {
  const r = discoverRequest(WISHES, { name: 'Sam' }, '', TODAY);
  assert.equal(r.model, 'claude-opus-5-5');
  const tool = r.tools[0];
  assert.equal(tool.type, 'web_search_20250305');
  assert.deepEqual(tool.user_location, { type: 'approximate', city: 'Cambridge', region: 'Massachusetts', country: 'US' });
  assert(tool.blocked_domains.includes('linkedin.com'));
  assert(r.user.includes('within 10 miles of Cambridge'));
});

test('discovery keeps only new https links off blocked boards', () => {
  const text = JSON.stringify({
    postings: [
      { url: 'https://boards.greenhouse.io/acme/jobs/1', title: 'Intern', employer: 'Acme', why: 'fits' },
      { url: 'https://boards.greenhouse.io/acme/jobs/1/', title: 'dup' },
      { url: 'http://insecure.example.com/job', title: 'x' },
      { url: 'https://www.linkedin.com/jobs/view/1', title: 'x' },
      { url: 'https://jobs.indeed.com/x', title: 'x' },
    ],
    contacts: [{ name: 'Hub', url: 'https://crhub.org', why: 'local' }, { name: '', url: 'https://noname.org' }],
  });
  const d = parseDiscovery(`Here you go:\n${text}`);
  assert.deepEqual(d.postings.map((p) => p.url), ['https://boards.greenhouse.io/acme/jobs/1']);
  assert.deepEqual(d.contacts.map((c) => c.name), ['Hub']);
  assert.deepEqual(parseDiscovery('no json'), { postings: [], contacts: [] });
  assert(BLOCKED.includes('glassdoor.com'));
});

test('each posting is checked against its own page', () => {
  const ctx = { url: 'https://acme.com/jobs/1', today: TODAY, wishes: WISHES };
  const good = checkPosting(
    {
      isPosting: true,
      status: 'open',
      statusQuote: 'We are accepting applications now',
      title: 'Engineering Intern',
      employer: 'Acme',
      location: 'Boston, MA',
      locationQuote: 'Location: Boston, MA (onsite)',
      workplace: 'onsite',
      pay: '$28/hour',
      payQuote: 'Pay: $28 per hour',
      deadline: '2027-01-15',
      deadlineQuote: 'Apply by January 15, 2027',
      eligibility: 'Rising juniors and seniors',
      eligibilityQuote: 'Open to rising juniors and seniors',
      level: 'undergraduate',
      applyUrl: 'https://evil.example/phish',
    },
    PAGE_A,
    ctx,
  );
  assert.equal(good.ok, true);
  assert.equal(good.posting.pay, '$28/hour');
  assert.equal(good.posting.deadline, '2027-01-15');
  assert.equal(good.posting.status, 'open');
  assert.equal(good.posting.distance, 3, 'Boston is about 3 miles from Cambridge');
  assert.equal(good.posting.applyUrl, 'https://acme.com/jobs/1', 'apply links must come from the page or its site');

  const unquoted = checkPosting({ isPosting: true, status: 'open', pay: '$50/hour', payQuote: 'Pay: $50 per hour', deadline: '2027-03-01', deadlineQuote: 'due March 1' }, PAGE_A, ctx);
  assert.equal(unquoted.posting.pay, '', 'pay is dropped when its quote is not on the page');
  assert.equal(unquoted.posting.deadline, '');

  assert.equal(checkPosting({ isPosting: true, status: 'closed' }, PAGE_CLOSED, ctx).reason, 'closed');
  assert.equal(checkPosting({ isPosting: false }, PAGE_A, ctx).reason, 'not a posting');
  assert.equal(checkPosting({ isPosting: true, level: 'graduate' }, PAGE_A, ctx).reason, 'graduate only');
  assert.equal(
    checkPosting({ isPosting: true, deadline: '2026-11-01', deadlineQuote: 'Apply by January 15, 2027' }, PAGE_A, ctx).reason,
    'deadline passed',
  );
  assert.equal(
    checkPosting({ isPosting: true, location: 'Seattle, WA', locationQuote: 'Rainier Bio Lab Intern, Seattle, WA' }, PAGE_FAR, ctx).reason,
    'out of area',
  );
  const unpaid = 'Volunteer intern. This is an unpaid internship in Boston, MA for students. '.repeat(4);
  assert.equal(checkPosting({ isPosting: true, pay: 'Unpaid', payQuote: 'This is an unpaid internship' }, unpaid, ctx).reason, 'unpaid');
});

test('contact emails are shown only when they are on the organization’s own site', () => {
  const c = checkContact({ name: 'Hub', url: 'https://www.crhub.org/about', why: 'local' }, PAGE_ORG + ' partner@gmail.com');
  assert.equal(c.email, 'careers@crhub.org');
  assert.equal(checkContact({ name: 'Hub', url: 'https://crhub.org' }, ''), null);
});

function fakeWorld({ discovery }) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    url = String(url);
    if (url.includes('api.anthropic.com')) {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (body.tools)
        return json({
          content: [{ type: 'server_tool_use' }, { type: 'text', text: JSON.stringify(discovery) }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 50000, output_tokens: 5000, server_tool_use: { web_search_requests: 6 } },
        });
      if (body.system.includes('read one web page')) {
        const page = body.messages[0].content;
        const facts = page.includes('Acme')
          ? { isPosting: true, status: 'open', statusQuote: 'We are accepting applications now', title: 'Engineering Intern', employer: 'Acme', location: 'Boston, MA', locationQuote: 'Location: Boston, MA (onsite)', workplace: 'onsite', pay: '$28/hour', payQuote: 'Pay: $28 per hour', level: 'undergraduate' }
          : page.includes('Beacon')
            ? { isPosting: true, status: 'closed' }
            : { isPosting: true, status: 'open', location: 'Seattle, WA', locationQuote: 'Rainier Bio Lab Intern, Seattle, WA' };
        return json({ content: [{ type: 'text', text: JSON.stringify(facts) }], usage: { input_tokens: 3000, output_tokens: 200 } });
      }
      if (body.system.includes('rank internships'))
        return json({ content: [{ type: 'text', text: JSON.stringify({ ranked: [{ i: 0, fit: 88, why: 'Device work near you.', check: 'Mention your imaging lab.' }] }) }], usage: { input_tokens: 2000, output_tokens: 300 } });
      throw new Error('unexpected AI call');
    }
    if (url.includes('api.tavily.com/extract')) {
      const { urls } = JSON.parse(init.body);
      const pages = { 'https://acme.com/jobs/1': PAGE_A, 'https://beacon.com/jobs/2': PAGE_CLOSED, 'https://rainier.com/jobs/3': PAGE_FAR, 'https://crhub.org': PAGE_ORG };
      return json({ results: urls.filter((u) => pages[u]).map((u) => ({ url: u, raw_content: pages[u] })) });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  return { calls, fetchImpl };
}

const DISCOVERY = {
  postings: [
    { url: 'https://acme.com/jobs/1', title: 'Engineering Intern', employer: 'Acme', why: 'Devices' },
    { url: 'https://beacon.com/jobs/2', title: 'Research Intern', employer: 'Beacon' },
    { url: 'https://rainier.com/jobs/3', title: 'Lab Intern', employer: 'Rainier' },
    { url: 'https://gone.com/jobs/4', title: 'Unreadable', employer: 'Gone' },
  ],
  contacts: [{ name: 'Charles River Hub', url: 'https://crhub.org', why: 'Hosts interns' }],
};

test('a full run shows only open, in-area postings it could read, ranked', async () => {
  const { calls, fetchImpl } = fakeWorld({ discovery: DISCOVERY });
  const ai = createAi({ apiKey: 'k', fetchImpl });
  const stages = [];
  const r = await runScout(ai, { wishes: WISHES, profile: {}, resume: '', today: TODAY, tavilyKey: 't', fetchImpl, progress: (s) => stages.push(s) });
  assert.deepEqual(stages, ['search', 'read', 'rank']);
  assert.deepEqual(r.postings.map((p) => p.employer), ['Acme']);
  assert.equal(r.postings[0].fit, 88);
  assert.equal(r.contacts[0].email, 'careers@crhub.org');
  assert.deepEqual(r.stats, { found: 4, checked: 1 });
  assert(r.cost > 0.3 && r.cost < 1.2, `cost ${r.cost}`);
  assert.equal(calls.filter((c) => c.model === 'claude-haiku-5-5').length, 3, 'only pages that loaded are checked');
});

test('the Scout route streams progress, spends credits, and refunds empty runs', async (t) => {
  for (const [discovery, expectRefund] of [
    [DISCOVERY, false],
    [{ postings: [], contacts: [] }, true],
  ]) {
    const { fetchImpl } = fakeWorld({ discovery });
    const env = { ANTHROPIC_API_KEY: 'k', TAVILY_API_KEY: 't', PRO_PREVIEW_CODES: 'preview-code-123' };
    const app = createApp({ env, fetchImpl, ai: createAi({ apiKey: 'k', fetchImpl }) });
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    t.after(() => new Promise((r) => app.close(r)));
    const base = `http://127.0.0.1:${app.address().port}`;
    const headers = { 'Content-Type': 'application/json', 'X-Pro-Code': 'preview-code-123' };

    const bad = await fetch(base + '/api/pro/scout', { method: 'POST', headers, body: JSON.stringify({ wishes: { city: 'Cambridge' } }) });
    assert.equal(bad.status, 400, 'checked before any credits are spent');

    const res = await fetch(base + '/api/pro/scout', { method: 'POST', headers, body: JSON.stringify({ wishes: { city: 'Cambridge', state: 'MA', field: 'biomedical engineering' } }) });
    const events = (await res.text()).split('\n\n').filter((b) => b.startsWith('data: ')).map((b) => JSON.parse(b.slice(6)));
    const last = events.at(-1);
    assert.equal(last.done, true);
    assert(events.some((e) => e.stage === 'search'));
    const status = await fetch(base + '/api/pro/status', { headers }).then((r) => r.json());
    if (expectRefund) {
      assert.equal(last.refunded, true);
      assert.equal(status.remaining.credits, CREDITS.preview, 'nothing found, nothing spent');
    } else {
      assert.equal(last.postings.length, 1);
      assert.equal(last.remaining, CREDITS.preview - CREDIT_COST.scout);
      assert.equal(status.remaining.credits, CREDITS.preview - CREDIT_COST.scout);
    }
  }
});

test('intro emails to local organizations are checked and cost email credits', async (t) => {
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    assert.match(body.system, /local organization/);
    return json({ content: [{ type: 'text', text: JSON.stringify({ subject: 'Summer help?', body: 'Hello, I am a student who would love to help with your device testing this summer.' }) }], usage: { input_tokens: 1000, output_tokens: 200 } });
  };
  const env = { ANTHROPIC_API_KEY: 'k', PRO_PREVIEW_CODES: 'preview-code-123' };
  const app = createApp({ env, fetchImpl, ai: createAi({ apiKey: 'k', fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (body) => fetch(base + '/api/pro/local-email', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pro-Code': 'preview-code-123' }, body: JSON.stringify(body) });
  assert.equal((await post({ org: '', wishes: { city: 'Cambridge', state: 'MA', field: 'devices' } })).status, 400);
  const ok = await post({ org: 'Charles River Hub', why: 'Hosts interns', wishes: { city: 'Cambridge', state: 'MA', field: 'devices' } });
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.email.subject, 'Summer help?');
  assert.equal(data.remaining, CREDITS.preview - CREDIT_COST.email);
});

test('Scout Lite is a smaller search that sends no profile or résumé', () => {
  const r = discoverRequest(WISHES, { name: 'Sam', school: 'Dartmouth' }, 'secret résumé', TODAY, { lite: true });
  assert.equal(r.model, 'claude-sonnet-5-5');
  assert.equal(r.tools[0].max_uses, 3);
  assert(!r.user.includes('Dartmouth') && !r.user.includes('secret'));
  assert(!r.system.includes('local organizations in the student'));
  assert.equal(parseDiscovery(JSON.stringify(DISCOVERY), { lite: true }).contacts.length, 0);
});

const CODES = 'student-aaaa1,student-bbbb1,student-cccc1,student-dddd1';
const events = async (res) => (await res.text()).split('\n\n').filter((b) => b.startsWith('data: ')).map((b) => JSON.parse(b.slice(6)));
const CAMBRIDGE = { city: 'Cambridge', state: 'MA', field: 'biomedical engineering' };

test('free Local Scout: needs sign-in, 4 a month for each student, from shared money', async (t) => {
  let now = Date.UTC(2026, 11, 1, 12);
  const start = async (env, discovery = DISCOVERY) => {
    const { fetchImpl } = fakeWorld({ discovery });
    const app = createApp({ env: { ANTHROPIC_API_KEY: 'k', TAVILY_API_KEY: 't', PRO_PREVIEW_CODES: CODES, ...env }, fetchImpl, clock: () => now, ai: createAi({ apiKey: 'k', fetchImpl }) });
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    t.after(() => new Promise((r) => app.close(r)));
    return `http://127.0.0.1:${app.address().port}`;
  };
  // Preview codes stand in for signed-in students here.
  const run = (base, code, wishes = CAMBRIDGE) =>
    fetch(base + '/api/scout/lite', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(code ? { 'X-Pro-Code': code } : {}) }, body: JSON.stringify({ wishes }) });

  const base = await start({});
  const guest = await run(base, '');
  assert.equal(guest.status, 401, 'guests are asked to sign in');
  assert.equal((await guest.json()).code, 'signin_required');
  assert.equal((await run(base, 'student-aaaa1', { city: 'Cambridge' })).status, 400, 'checked before anything is spent');
  const first = (await events(await run(base, 'student-aaaa1'))).at(-1);
  assert.equal(first.done, true);
  assert.equal(first.lite, true);
  assert.equal(first.left, 3);
  assert.deepEqual(first.postings.map((p) => p.employer), ['Acme']);
  assert.equal(first.postings[0].fit, undefined, 'no fit ranking in the free version');
  for (let i = 0; i < 3; i++) assert.equal((await events(await run(base, 'student-aaaa1'))).at(-1).done, true);
  const fifth = await run(base, 'student-aaaa1');
  assert.equal(fifth.status, 429);
  const used = await fifth.json();
  assert.equal(used.code, 'free_used');
  assert.match(used.error, /4 more on January 1/);
  assert.equal((await run(base, 'student-bbbb1')).status, 200, 'another student is not affected');
  now = Date.UTC(2027, 0, 1, 1);
  assert.equal((await run(base, 'student-aaaa1')).status, 200, 'a new month starts again');

  // $0.10 a day: five days' worth ($0.50) is open on the 1st, and each search sets aside $0.25, then costs about $0.22.
  now = Date.UTC(2026, 11, 1, 12);
  const small = await start({ FREE_SCOUT_DAILY_USD: '0.1' });
  await (await run(small, 'student-bbbb1')).text();
  await (await run(small, 'student-bbbb1')).text();
  const busy = await run(small, 'student-cccc1');
  assert.equal(busy.status, 429);
  assert.equal((await busy.json()).code, 'free_busy');
  now += 3 * 86400000;
  assert.equal((await run(small, 'student-cccc1')).status, 200, 'money adds up on quiet days');

  const empty = await start({}, { postings: [], contacts: [] });
  for (let i = 0; i < 8; i++) assert.equal((await events(await run(empty, 'student-dddd1'))).at(-1).refunded, true, 'an empty search is given back');
  assert.equal((await run(empty, 'student-dddd1')).status, 429, 'but not without end');
});

/** Supabase's server-only functions from 017, in memory. */
function limitsDb(world, { plan = 'free' } = {}) {
  const uses = new Map();
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    url = String(url);
    if (!url.startsWith('https://db.test')) return world(url, init);
    if (url.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer good' ? json({ id: 'user-1' }) : new Response('{}', { status: 401 });
    if (url.includes('/rest/v1/subscriptions')) return json(plan === 'pro' ? [{ status: 'active', plan: 'monthly', current_period_end: null }] : []);
    if (url.includes('/rest/v1/ai_usage')) return json([]);
    const name = url.split('/rpc/')[1];
    if (name === 'join_my_school') return json(null);
    const b = JSON.parse(init.body);
    calls.push([name, b]);
    if (name === 'consume_ai_credits') return json([{ allowed: true, remaining: 910 }]);
    assert.equal(init.headers.Authorization, 'Bearer secret', 'only the server key can change counts');
    const u = uses.get(b.p_period) || { used: 0, tries: 0, usd: 0, spent: 0 };
    uses.set(b.p_period, u);
    const proUsed = () => Math.min(1, Math.round(((u.usd + Math.max(0, (uses.get(b.p_prev)?.usd || 0) - b.p_budget)) / b.p_budget) * 100) / 100);
    if (name === 'claim_scout_usd') {
      const used = proUsed();
      if (used >= 1 || u.spent >= b.p_budget * 2) return json({ ok: false, used });
      u.usd += b.p_reserve;
      u.spent += b.p_reserve;
      return json({ ok: true, used });
    }
    if (name === 'adjust_scout_usd') {
      u.usd = Math.max(0, u.usd + b.p_usd);
      u.spent = Math.max(0, u.spent + b.p_spent);
    }
    if (name === 'pro_scout_status') return json({ used: proUsed() });
    if (name === 'claim_scout') {
      if (u.used + b.p_amount > b.p_cap) return json({ ok: false, left: b.p_cap - u.used });
      u.used += b.p_amount;
      return json({ ok: true, left: b.p_cap - u.used });
    }
    if (name === 'release_scout') u.used -= b.p_amount;
    if (name === 'scout_status') return json({ ...u, open: true });
    if (name === 'claim_free_pool') return json('2026-12-08');
    return new Response(null, { status: 204 });
  };
  return { fetchImpl, calls, uses };
}
async function limited(t, opts, discovery = DISCOVERY) {
  const db = limitsDb(fakeWorld({ discovery }).fetchImpl, opts);
  const env = { ANTHROPIC_API_KEY: 'k', TAVILY_API_KEY: 't', SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret', ...opts?.env };
  const { fetchImpl } = db;
  const app = createApp({ env, fetchImpl, clock: () => Date.UTC(2026, 11, 8, 12), pro: createPro({ env, fetchImpl }), ai: createAi({ apiKey: 'k', fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer good' };
  return {
    ...db,
    run: (path, wishes = CAMBRIDGE, h = headers) => fetch(base + path, { method: 'POST', headers: h, body: JSON.stringify({ wishes }) }),
    status: () => fetch(base + '/api/pro/status', { headers }).then((r) => r.json()),
  };
}

test('free Local Scout counts in Supabase, records the cost and settles the shared money', async (t) => {
  const s = await limited(t);
  assert.equal((await s.run('/api/scout/lite', CAMBRIDGE, { 'Content-Type': 'application/json', Authorization: 'Bearer bad' })).status, 401, 'an expired sign-in is asked to sign in again');
  assert.deepEqual((await s.status()).scout, { left: 4, of: 4, per: 'month', resets: '2027-01-01', open: true });
  s.calls.length = 0;
  await (await s.run('/api/scout/lite')).text();
  assert.deepEqual(s.calls.map((c) => c[0]), ['claim_scout', 'claim_free_pool', 'log_ai_cost', 'settle_free_pool']);
  assert.deepEqual(s.calls[0][1], { p_user: 'user-1', p_period: 'free:2026-12', p_amount: 2, p_cap: 8 });
  assert.equal(s.calls[2][1].p_tool, 'scout-free');
  assert.ok(s.calls[3][1].p_cost > 0);
  assert.equal((await s.status()).scout.left, 3);
});

test('Pro Local Scout: a weekly budget of what the searches really cost, shown only as a share used', async (t) => {
  const s = await limited(t, { plan: 'pro', env: { PRO_SCOUT_WEEKLY_USD: '1' } });
  assert.deepEqual((await s.status()).scout, { used: 0, per: 'week', resets: '2026-12-14' });
  const two = { ...CAMBRIDGE, places: [{ city: 'Cambridge', state: 'MA' }, { city: 'Providence', state: 'RI' }] };
  let ran = 0;
  let no;
  for (let i = 0; i < 10 && !no; i++) {
    const r = await s.run('/api/pro/scout', i ? CAMBRIDGE : two);
    if (r.status === 429) no = r;
    else ran++, await r.text();
  }
  assert.ok(ran >= 2 && ran < 10, `${ran} searches ran`);
  const costs = s.calls.filter((c) => c[0] === 'log_ai_cost' && c[1].p_tool === 'scout').reduce((a, c) => a + c[1].p_usd, 0);
  assert.ok(Math.abs(s.uses.get('pro:2026-12-07').usd - costs) < 0.001, 'the week counts the real cost, not what was set aside');
  assert.ok(costs >= 1, 'the last search may start with a little left and go over');
  assert.deepEqual((await s.status()).scout, { used: 1, per: 'week', resets: '2026-12-14' }, 'no dollars are sent to the page');
  s.calls.length = 0;
  const body = await (no || (await s.run('/api/pro/scout'))).json();
  assert.equal(body.code, 'scout_week');
  assert.match(body.error, /starts again on Monday, December 14/);
  assert.ok(!s.calls.some((c) => c[0] === 'consume_ai_credits'), 'credits are untouched');
});

test('what a Pro week goes over comes off the next week, and only that week', async (t) => {
  const s = await limited(t, { plan: 'pro', env: { PRO_SCOUT_WEEKLY_USD: '2' } });
  s.uses.set('pro:2026-11-30', { used: 0, tries: 0, usd: 2.5, spent: 2.5 });
  assert.equal((await s.status()).scout.used, 0.25);
  s.uses.set('pro:2026-11-30', { used: 0, tries: 0, usd: 4.4, spent: 4.4 });
  assert.equal((await s.status()).scout.used, 1);
  assert.equal((await s.run('/api/pro/scout')).status, 429);
  s.uses.set('pro:2026-11-23', { used: 0, tries: 0, usd: 9, spent: 9 });
  s.uses.delete('pro:2026-11-30');
  assert.equal((await s.status()).scout.used, 0, 'two weeks back doesn’t count');
});

test('a Pro search that finds nothing doesn’t use up the week, but can’t be repeated without end', async (t) => {
  const s = await limited(t, { plan: 'pro', env: { PRO_SCOUT_WEEKLY_USD: '1' } }, { postings: [], contacts: [] });
  await (await s.run('/api/pro/scout')).text();
  const week = s.uses.get('pro:2026-12-07');
  assert.equal(week.usd, 0);
  assert.ok(week.spent > 0);
  let runs = 1;
  while (runs < 20 && (await s.run('/api/pro/scout').then(async (r) => (await r.text(), r.status))) === 200) runs++;
  assert.ok(runs < 20, 'empty searches stop at twice the week');
  assert.equal((await s.status()).scout.used, 0);
});

// ---- The cheaper search (13 Dec 2026): four short Sonnet searches instead of one long Opus one ----
test('split search: four searchers on Sonnet, two web searches each, merged in turn with each link once', async () => {
  const { lensRequest, mergeDiscovery, LENSES } = await import('../lib/scout.mjs');
  const { MODELS } = await import('../lib/ai.mjs');
  assert.equal(LENSES.length, 4);
  const req = lensRequest(WISHES, {}, '', TODAY, LENSES[1]);
  assert.equal(req.model, MODELS.fast);
  assert.equal(req.tools[0].max_uses, 2);
  assert.deepEqual(req.tools[0].blocked_domains, BLOCKED);
  assert.match(req.system, /one of four searchers/);
  assert.match(req.system, /hospitals/);
  const p = (u) => ({ url: u, title: 't', employer: 'e', why: '' });
  const merged = mergeDiscovery(
    [
      { postings: [p('https://a.com/1'), p('https://a.com/2')], contacts: [{ url: 'https://c.org', name: 'C', why: '' }] },
      { postings: [p('https://b.com/1'), p('https://a.com/1/')], contacts: [] },
    ],
    WISHES,
  );
  assert.deepEqual(merged.postings.map((x) => x.url), ['https://a.com/1', 'https://b.com/1', 'https://a.com/2'], 'in turn, the repeated link once');
  assert.equal(merged.contacts.length, 1);
});

test('split search runs by default; one searcher failing is fine; classic is still there', async () => {
  const calls = [];
  const posting = { url: 'https://acme.com/jobs/1', title: 'Intern', employer: 'Acme', why: 'fits' };
  const ai = {
    agent: async (o) => {
      calls.push(o.model);
      if (calls.length === 2) throw Object.assign(new Error('overloaded'), { cost: 0.01 });
      return { text: JSON.stringify({ postings: [{ ...posting, url: `https://acme.com/jobs/${calls.length}` }], contacts: [] }), cost: 0.05 };
    },
    json: async () => ({ value: {}, cost: 0 }),
  };
  const fetchImpl = async () => new Response(JSON.stringify({ results: [] }), { headers: { 'Content-Type': 'application/json' } });
  const { MODELS } = await import('../lib/ai.mjs');
  const r = await runScout(ai, { wishes: WISHES, profile: {}, resume: '', today: TODAY, tavilyKey: 't', fetchImpl });
  assert.deepEqual(calls, [MODELS.fast, MODELS.fast, MODELS.fast, MODELS.fast]);
  assert.equal(r.stats.found, 3, 'three searchers answered');
  assert.ok(Math.abs(r.cost - 0.16) < 0.001, 'the failed searcher’s cost is counted too');
  calls.length = 0;
  await runScout(ai, { wishes: WISHES, profile: {}, resume: '', today: TODAY, tavilyKey: 't', fetchImpl, mode: 'classic' });
  assert.deepEqual(calls, [MODELS.best]);
});
