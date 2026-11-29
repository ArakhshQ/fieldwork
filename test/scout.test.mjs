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

test('free Local Scout: needs sign-in, once a day per student, under a shared daily cap', async (t) => {
  const CODES = 'student-aaaa1,student-bbbb1,student-cccc1,student-dddd1';
  const start = async (env, discovery = DISCOVERY) => {
    const { fetchImpl } = fakeWorld({ discovery });
    const app = createApp({ env: { ANTHROPIC_API_KEY: 'k', TAVILY_API_KEY: 't', PRO_PREVIEW_CODES: CODES, ...env }, fetchImpl, ai: createAi({ apiKey: 'k', fetchImpl }) });
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    t.after(() => new Promise((r) => app.close(r)));
    return `http://127.0.0.1:${app.address().port}`;
  };
  // Preview codes stand in for signed-in students here.
  const run = (base, code, wishes = { city: 'Cambridge', state: 'MA', field: 'biomedical engineering' }) =>
    fetch(base + '/api/scout/lite', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(code ? { 'X-Pro-Code': code } : {}) }, body: JSON.stringify({ wishes }) });
  const events = async (res) => (await res.text()).split('\n\n').filter((b) => b.startsWith('data: ')).map((b) => JSON.parse(b.slice(6)));

  const base = await start({});
  const guest = await run(base, '');
  assert.equal(guest.status, 401, 'guests are asked to sign in');
  assert.equal((await guest.json()).code, 'signin_required');
  assert.equal((await run(base, 'student-aaaa1', { city: 'Cambridge' })).status, 400, 'checked before anything is spent');
  const first = (await events(await run(base, 'student-aaaa1'))).at(-1);
  assert.equal(first.done, true);
  assert.equal(first.lite, true);
  assert.deepEqual(first.postings.map((p) => p.employer), ['Acme']);
  assert.equal(first.postings[0].fit, undefined, 'no fit ranking in the free version');
  const again = await run(base, 'student-aaaa1');
  assert.equal(again.status, 429);
  assert.equal((await again.json()).code, 'free_used');

  const capped = await start({ FREE_SCOUTS_PER_DAY: '1' });
  assert.equal((await run(capped, 'student-bbbb1')).status, 200);
  const busy = await run(capped, 'student-cccc1');
  assert.equal(busy.status, 429);
  assert.equal((await busy.json()).code, 'free_busy');

  const empty = await start({}, { postings: [], contacts: [] });
  const none = (await events(await run(empty, 'student-dddd1'))).at(-1);
  assert.equal(none.refunded, true);
  assert.equal((await run(empty, 'student-dddd1')).status, 200, 'an empty search gives the free search back');
});

test('free Local Scout keeps its daily count in Supabase when the secret key is set', async (t) => {
  const { fetchImpl: world } = fakeWorld({ discovery: DISCOVERY });
  const rpcs = [];
  const used = new Set();
  const fetchImpl = async (url, init = {}) => {
    url = String(url);
    if (!url.startsWith('https://db.test')) return world(url, init);
    if (url.endsWith('/auth/v1/user')) {
      const token = init.headers.Authorization.slice(7);
      return token === 'good' ? json({ id: 'user-1' }) : new Response('{}', { status: 401 });
    }
    if (url.includes('/rest/v1/subscriptions')) return json([]);
    const name = url.split('/rpc/')[1];
    if (name === 'join_my_school') return json(null); // not in a school
    const body = JSON.parse(init.body);
    rpcs.push([name, body]);
    assert.equal(init.headers.Authorization, 'Bearer secret', 'only the server key can change counts');
    if (name === 'claim_free_scout') {
      if (used.has(body.p_user)) return json('used');
      used.add(body.p_user);
      return json('ok');
    }
    if (name === 'finish_free_scout') return new Response(null, { status: 204 });
    throw new Error('unexpected ' + url);
  };
  const env = { ANTHROPIC_API_KEY: 'k', TAVILY_API_KEY: 't', SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret' };
  const app = createApp({ env, fetchImpl, pro: createPro({ env, fetchImpl }), ai: createAi({ apiKey: 'k', fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const run = (token) =>
    fetch(base + '/api/scout/lite', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ wishes: { city: 'Cambridge', state: 'MA', field: 'biomedical engineering' } }) });

  assert.equal((await run('bad')).status, 401, 'an expired sign-in is asked to sign in again');
  const ok = await run('good');
  assert.equal(ok.status, 200);
  await ok.text();
  assert.deepEqual(rpcs.map((r) => r[0]), ['claim_free_scout', 'finish_free_scout']);
  assert.equal(rpcs[0][1].p_user, 'user-1');
  assert.equal(rpcs[1][1].p_keep, true);
  assert(rpcs[1][1].p_cost > 0);
  assert.equal((await run('good')).status, 429, 'the database remembers today’s search');
});
