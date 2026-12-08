import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server.mjs';
import { cleanProgram, cleanSchool, openInternships, reuPrograms, stillOpen, targetSummer, MIN_ENTRIES } from '../lib/seo.mjs';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const job = (over = {}) => ({
  id: 'x',
  title: 'Software Engineer Intern (Summer 2027)',
  company: 'Acme',
  url: 'https://jobs.example.com/1',
  places: [{ city: 'Boston', state: 'MA' }],
  remote: false,
  season: 'Summer 2027',
  postedAt: '2026-11-20T00:00:00Z',
  ...over,
});
const reu = (over = {}) => ({ id: 'nsf-reu:1', source: 'nsf-reu', title: 'Marine Biology on the Coast', institution: 'Ohio State University, the', city: 'Columbus', state: 'OH', pi: 'A Person', url: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=1', awardUrl: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=1', summary: '', end: '2028-03-31', ...over });

async function server(t, { jobs = [], programs = [] } = {}) {
  const app = createApp({
    env: { SITE_URL: 'https://internium.app' },
    clock: () => NOW,
    catalog: { all: async () => ({ generatedAt: '2026-12-07T08:00:00Z', boardsOk: 3, jobs }), info: async () => ({}), search: async () => ({}) },
    research: { all: async () => ({ generatedAt: '2026-12-06T08:00:00Z', programs, labs: [] }), info: async () => ({}), search: async () => ({}) },
  });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  return { get: (p, init) => fetch(base + p, { redirect: 'manual', ...init }), text: (p) => fetch(base + p).then((r) => r.text()) };
}

test('the season moves to next summer in September', () => {
  assert.equal(targetSummer(Date.parse('2026-08-31T12:00:00Z')), 2026);
  assert.equal(targetSummer(Date.parse('2026-09-01T12:00:00Z')), 2027);
});

test('only current US roles an undergraduate could apply to are listed', () => {
  const kept = openInternships(
    {
      jobs: [
        job(),
        job({ id: 'dup' }),
        job({ title: 'Research Intern (PhD)' }),
        job({ title: 'Crypto Legal Intern' }),
        job({ title: 'Old Intern', postedAt: '2019-10-10T00:00:00Z' }),
        job({ title: 'Toronto Intern', places: [{ city: 'Toronto, ON,', state: 'CA' }] }),
        job({ title: 'Bad link Intern', url: 'javascript:alert(1)' }),
        job({ title: 'BS/MS Intern', places: [{ city: 'new york', state: 'NY' }] }),
      ],
    },
    NOW,
  );
  assert.deepEqual(kept.map((j) => j.title).sort(), ['BS/MS Intern', 'Software Engineer Intern (Summer 2027)']);
  assert.equal(kept.find((j) => j.title === 'BS/MS Intern').places[0].city, 'New York');
});

test('grant records become readable names, and only programs funded into the summer count', () => {
  assert.equal(cleanProgram(', NanoNYC'), 'NanoNYC');
  assert.equal(cleanProgram('in Neural Science'), 'Research in Neural Science');
  assert.equal(cleanSchool('Ohio State University, the'), 'The Ohio State University');
  assert.equal(cleanSchool('Trustees of Boston University'), 'Boston University');
  assert.equal(cleanSchool('Utah State Higher Education System--University of Utah'), 'University of Utah');
  assert.equal(reuPrograms({ programs: [reu(), reu({ title: 'Ending soon', end: '2027-03-31' }), reu({ source: 'nih-r25' })] }, 2027).length, 1);
});

test('checked programs leave the page once their deadline passes', async () => {
  const data = JSON.parse(await readFile(new URL('../data/programs.json', import.meta.url), 'utf8'));
  for (const r of [...data.reu, ...data.highSchool]) {
    assert.match(r.url, /^https:\/\//, r.name);
    assert.ok(!r.deadline || /^20\d\d-\d\d-\d\d$/.test(r.deadline), r.name);
  }
  assert.ok(data.reu.every((r) => r.deadline && r.pages.length));
  assert.equal(stillOpen(data.reu, Date.parse('2027-04-01')).length, 0);
  assert.ok(stillOpen(data.highSchool, Date.parse('2026-12-12')).every((r) => r.name !== 'Research Science Institute'));
});

test('search pages have their own title, description, canonical address and valid data', async (t) => {
  const jobs = Array.from({ length: MIN_ENTRIES }, (_, i) => job({ title: `Software Engineer Intern ${i} <b>(Summer 2027)`, url: `https://jobs.example.com/${i}` }));
  const programs = Array.from({ length: MIN_ENTRIES }, (_, i) => reu({ title: `Marine Biology ${i}` }));
  const { get, text } = await server(t, { jobs, programs });
  const map = await text('/sitemap.xml');
  const paths = [...map.matchAll(/<loc>https:\/\/internium\.app([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.ok(paths.includes('/internships/computer-science') && paths.includes('/reu-programs/biology') && paths.includes('/guides'));
  assert.match(map, /\/summer-internships<\/loc><lastmod>2026-12-07</);
  const titles = new Set();
  for (const p of paths) {
    const res = await get(p);
    assert.equal(res.status, 200, p);
    const html = await res.text();
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    assert.ok(!titles.has(title), `two pages are called ${title}`);
    titles.add(title);
    assert.match(html, /name="description"\s+content="[^"]{40,}"/, p);
    assert.ok(html.includes(`<link rel="canonical" href="https://internium.app${p}" />`), `${p} canonical`);
    assert.ok(html.includes('/favicon.ico') && html.includes('/icon-192.png'), `${p} icon`);
    assert.ok(!/name="robots" content="noindex/.test(html), `${p} is in the sitemap but noindex`);
    for (const m of html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)) JSON.parse(m[1]);
    // Google's rules: JobPosting only on a page about one job, and no FAQ markup for rich results.
    assert.ok(!/JobPosting|FAQPage/.test(html), p);
  }
  assert.match(await text('/internships/spring'), /noindex/, 'no spring roles in this catalog');
  const cs = await text('/internships/computer-science');
  assert.ok(cs.includes('&lt;b&gt;') && !cs.includes('Intern 0 <b>'), 'listing text is escaped');
});

test('a list with too few real entries stays out of search', async (t) => {
  const { get, text } = await server(t, { jobs: [job()] });
  assert.doesNotMatch(await text('/sitemap.xml'), /\/internships\/design</);
  const res = await get('/internships/design');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /content="noindex, follow"/);
});

test('icons are real files, each page has one address, and unchanged pages answer 304', async (t) => {
  const { get } = await server(t);
  const ico = await get('/favicon.ico');
  assert.equal(ico.headers.get('content-type'), 'image/x-icon');
  assert.deepEqual([...new Uint8Array(await ico.arrayBuffer()).slice(0, 4)], [0, 0, 1, 0]);
  const png = Buffer.from(await (await get('/icon-192.png')).arrayBuffer());
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [192, 192]);
  assert.equal((await get('/pricing.html')).headers.get('location'), '/pricing');
  assert.equal((await get('/index.html')).headers.get('location'), '/');
  assert.equal((await get('/guides/?a=1')).headers.get('location'), '/guides?a=1');
  assert.equal((await get('/internships/nothing-here')).status, 404);
  const first = await get('/guides');
  assert.equal((await get('/guides', { headers: { 'If-None-Match': `W/${first.headers.get('etag')}` } })).status, 304);
  assert.match((await get('/internship-tracker.csv')).headers.get('content-type'), /text\/csv/);
});
