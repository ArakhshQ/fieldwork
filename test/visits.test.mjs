// The private visit count: what is kept, what is refused, and that nothing identifying is stored.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server.mjs';
import { visitSource, visitDevice } from '../lib/visits.mjs';

const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret', ADMIN_EMAILS: 'owner@internium.app', STRIPE_AUTO_SETUP: 'off' };
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const IPHONE_IG = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 410.0';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function site(t, { now = Date.parse('2026-12-17T15:00:00Z') } = {}) {
  const saved = [];
  let time = now;
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname === '/auth/v1/user') return init.headers.Authorization === 'Bearer owner' ? json({ id: 'u1', email: 'owner@internium.app' }) : json({}, 401);
    if (u.pathname === '/rest/v1/rpc/record_visit') {
      assert.equal(init.headers.Authorization, 'Bearer secret');
      saved.push(JSON.parse(init.body));
      return json(null);
    }
    if (u.pathname === '/rest/v1/rpc/admin_visits') {
      assert.equal(init.headers.Authorization, 'Bearer secret');
      return json({ daily: [{ day: '2026-12-17', visitors: 2, pages: 3 }], landing: [], sources: [], devices: [], countries: [], recent: [] });
    }
    return json({}, 404);
  };
  const app = createApp({ env: ENV, fetchImpl, clock: () => time });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const visit = (body, headers = {}) =>
    fetch(`${base}/api/visit`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': CHROME, 'X-Forwarded-For': '203.0.113.7', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { base, visit, saved, tick: (ms) => (time += ms) };
}

test('a page opened in a browser is counted, with no IP address or browser name kept', async (t) => {
  const { visit, saved } = await site(t);
  const res = await visit({ path: '/reu-programs/computer-science', ref: 'www.google.com', utm: '' });
  assert.equal(res.status, 204);
  assert.equal(saved.length, 1);
  assert.deepEqual({ ...saved[0], p_visitor: 'x' }, { p_visitor: 'x', p_path: '/reu-programs/computer-science', p_source: 'Google', p_device: 'computer', p_country: '' });
  assert.match(saved[0].p_visitor, /^[0-9a-f]{24}$/);
  const all = JSON.stringify(saved);
  assert.ok(!all.includes('203.0.113.7') && !all.includes('Chrome'), 'no address, no browser name');
});

test('one browser is one visitor for the day, another address is another, and tomorrow the code changes', async (t) => {
  const { visit, saved, tick } = await site(t);
  await visit({ path: '/' });
  await visit({ path: '/pricing' });
  await visit({ path: '/' }, { 'X-Forwarded-For': '198.51.100.9' });
  tick(24 * 3600000);
  await visit({ path: '/' });
  const [a, b, c, d] = saved.map((s) => s.p_visitor);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
});

test('crawlers, other sites, private pages and malformed reports are not counted, and still get 204', async (t) => {
  const { visit, saved } = await site(t);
  for (const res of [
    await visit({ path: '/' }, { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }),
    await visit({ path: '/' }, { 'User-Agent': 'Mozilla/5.0 (compatible; sitewatch/1.0; contract-address monitor)' }),
    await visit({ path: '/' }, { Origin: 'https://evil.example' }),
    await visit({ path: '/admin' }),
    await visit({ path: '/api/config' }),
    await visit({ path: '/contract/abc' }),
    await visit({ path: '/?q=my+search' }),
    await visit({ path: 'https://evil.example/' }),
    await visit('not json'),
    await visit({ path: `/${'a'.repeat(3000)}` }),
  ])
    assert.equal(res.status, 204);
  assert.equal(saved.length, 0);
});

test('one address can report at most 20 pages a minute', async (t) => {
  const { visit, saved } = await site(t);
  for (let i = 0; i < 25; i++) await visit({ path: '/' });
  assert.equal(saved.length, 20);
});

test('where a visit came from: the tag on the link, then the linking site, then the app it opened in', () => {
  assert.equal(visitSource({ utm: 'instagram', ref: 'www.google.com' }), 'Instagram');
  assert.equal(visitSource({ utm: 'Newsletter_1' }), 'newsletter_1');
  assert.equal(visitSource({ ref: 'l.instagram.com' }), 'Instagram');
  assert.equal(visitSource({ ref: 'www.google.co.uk' }), 'Google');
  assert.equal(visitSource({ ref: 'career.dartmouth.edu' }), 'career.dartmouth.edu');
  assert.equal(visitSource({ ref: 'www.internium.app', host: 'internium.app' }), 'Direct');
  assert.equal(visitSource({ ref: '<script>', utm: 'a b' }), 'Direct');
  assert.equal(visitSource({ ua: IPHONE_IG }), 'Instagram');
  assert.equal(visitSource({ ua: CHROME }), 'Direct');
  assert.equal(visitDevice(IPHONE_IG), 'phone');
  assert.equal(visitDevice(CHROME), 'computer');
  assert.equal(visitDevice('Mozilla/5.0 (iPad; CPU OS 19_1 like Mac OS X) AppleWebKit/605.1.15'), 'tablet');
});

test('only the owner can read the visit count', async (t) => {
  const { base } = await site(t);
  assert.equal((await fetch(`${base}/api/admin/visits`)).status, 403);
  assert.equal((await fetch(`${base}/api/admin/visits`, { headers: { Authorization: 'Bearer someone' } })).status, 403);
  const res = await fetch(`${base}/api/admin/visits`, { headers: { Authorization: 'Bearer owner' } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).daily[0].visitors, 2);
});

test('every page reports its visit, and the policy and the database match what the code does', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  for (const f of ['public/js/main.js', 'public/js/site.js']) assert.match(read(f), /countVisit\(\);/, f);
  const beacon = read('public/js/visit.js');
  for (const part of ['inApp()', 'globalPrivacyControl', 'doNotTrack', 'fieldwork-not-counted', 'location.pathname']) assert.ok(beacon.includes(part), part);
  assert.doesNotMatch(beacon, /document\.cookie|localStorage\.setItem|location\.href/);
  const sql = read('supabase/023_site_visits.sql');
  assert.ok(sql.includes('revoke all on public.site_visits from anon, authenticated'));
  for (const f of ['record_visit(text, text, text, text, text)', 'admin_visits(integer)']) assert.ok(sql.includes(f), f);
  assert.ok(sql.includes("revoke all on function public.' || f || ' from public, anon, authenticated"));
  assert.doesNotMatch(sql, /\b(ip|address|user_agent|ua)\s+(text|inet|cidr)\b/i, 'no column for an address or a browser name');
  const privacy = read('public/privacy.html');
  for (const part of ['without cookies', 'IP address itself', 'deleted after 180 days', 'Do Not Track'].map((s) => s.replace(/\s+/g, ' '))) assert.ok(privacy.replace(/\s+/g, ' ').includes(part), part);
  assert.ok(sql.includes('today - 180'));
});
