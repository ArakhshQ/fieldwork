// The night atlas: GET /api/atlas, GET /atlas/us.svg and the board rows put into the home page
// (docs/design/DIRECTION.md, sections 6.4 to 6.6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createApp } from '../server.mjs';
import { createCatalog } from '../lib/internships.mjs';
import { createResearchCatalog } from '../lib/research.mjs';
import { createAtlas, buildAtlas, boardRow, fillBoard, internshipTopic, researchTopic, TOPICS, NO_TOPIC } from '../lib/atlas.mjs';
import { project, unproject, miles } from '../public/js/geo.js';

const NOW = Date.parse('2026-12-22T19:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const day = (n) => new Date(NOW + n * 86400000).toISOString().slice(0, 10);
const H = 3600000;

const JOBS = {
  generatedAt: iso(NOW - 2 * H),
  jobs: [
    { id: 'greenhouse:acme:1', title: 'Software Engineering Intern', company: 'Acme', url: 'https://boards.greenhouse.io/acme/jobs/1', places: [{ city: 'Boston', state: 'MA' }], remote: false, postedAt: iso(NOW - H) },
    { id: 'greenhouse:evil:2', title: '<script>alert(1)</script> Data Intern', company: 'A&B "Co"', url: 'https://example.com/jobs/2?a=1&b=2', places: [{ city: 'San Francisco', state: 'CA' }], remote: false, postedAt: iso(NOW - 2 * H) },
    { id: 'lever:far:3', title: 'Marketing Intern', company: 'Far Away', url: 'https://jobs.lever.co/far/3', places: [], remote: true, postedAt: iso(NOW - 3 * H) },
    { id: 'lever:bad:4', title: 'Finance Intern', company: 'Bad Link', url: 'javascript:alert(1)', places: [{ city: 'Chicago', state: 'IL' }], remote: false, postedAt: iso(NOW - 4 * H) },
    { id: 'lever:north:5', title: 'Design Intern', company: 'North', url: 'https://jobs.lever.co/north/5', places: [{ city: 'Toronto', state: 'ON' }], remote: false, postedAt: iso(NOW - 5 * H) },
    { id: 'lever:old:6', title: 'Business Intern', company: 'Old Co', url: 'https://jobs.lever.co/old/6', places: [{ city: 'Denver', state: 'CO' }], remote: false, postedAt: iso(NOW - 800 * 86400000) },
    { id: 'workday:bio:7', title: 'Biology Lab Intern', company: 'BioCo', url: 'https://bio.wd5.myworkdayjobs.com/x/job/7', places: [{ city: 'Austin', state: 'TX' }], remote: false, postedAt: iso(NOW - 10 * 86400000), checkedAt: iso(NOW - 86400000) },
    { id: 'greenhouse:grad:8', title: 'PhD Research Intern', company: 'Lab Inc', url: 'https://boards.greenhouse.io/lab/jobs/8', places: [{ city: 'Seattle', state: 'WA' }], remote: false, postedAt: iso(NOW - 30 * 60000) },
  ],
};
const RESEARCH = {
  generatedAt: iso(NOW - 4 * H),
  programs: [
    { id: 'nsf-reu:9000001', source: 'nsf-reu', title: 'REU Site: Marine Biology on the Coast', institution: 'Trustees of the University of Pennsylvania', city: 'Philadelphia', state: 'PA', pi: 'Jane Zebrafish', email: 'jane@upenn.example', url: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=9000001', summary: 'Students study marine biology.', deadline: day(10), stipend: '$7,000' },
    { id: 'nih-r25:abc', source: 'nih-r25', title: 'Summer Cancer Research Program', institution: 'Johns Hopkins University', city: 'Baltimore', state: 'MD', pi: 'Quentin Oncologist', url: 'https://reporter.nih.gov/project-details/abc', summary: 'Cancer research for undergraduates.' },
    { id: 'nsf-reu:9000003', source: 'nsf-reu', title: 'REU Site: Closed Chemistry', institution: 'Closed University', city: 'Denver', state: 'CO', pi: 'Closed Person', url: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=9000003', summary: 'Chemistry.', closed: 'Applications for summer 2027 closed on December 1, 2026.' },
    { id: 'nsf-reu:9000004', source: 'nsf-reu', title: 'REU Site: Computing for Good', institution: 'Late University', city: 'Austin', state: 'TX', pi: 'Late Person', url: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=9000004', summary: 'Computing and software.', deadline: day(60) },
  ],
  labs: [
    { id: 'nih:R01LAB1', source: 'nih', pi: 'Alan Turingtest', email: 'alan@lab.example', institution: 'Boston University', city: 'Boston', state: 'MA', title: 'Secret Zeta Lab Project Title', agency: 'NIH', awardDate: day(-1), topics: 'Cancer immunology' },
    { id: 'nsf:2000002', source: 'nsf', pi: 'No Place', institution: 'Nowhere College', city: '', state: '', title: 'Unplaced Lab', agency: 'NSF', awardDate: day(-30), topics: 'Physics' },
  ],
};

async function fixtures(t, jobs = JOBS, research = RESEARCH) {
  const dir = await mkdtemp(path.join(tmpdir(), 'atlas-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, 'internships.json'), JSON.stringify(jobs));
  await writeFile(path.join(dir, 'research.json'), JSON.stringify(research));
  return {
    catalog: createCatalog({ file: path.join(dir, 'internships.json') }),
    research: createResearchCatalog({ file: path.join(dir, 'research.json') }),
  };
}

async function serve(t, opts) {
  const app = createApp({ env: {}, clock: () => NOW, fetchImpl: async () => new Response('{}', { status: 404 }), ...opts });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  return `http://127.0.0.1:${app.address().port}`;
}

const words = (b64) => {
  const buf = Buffer.from(b64, 'base64');
  return Array.from({ length: buf.length / 4 }, (_, i) => buf.readUInt32LE(i * 4));
};

test('GET /api/atlas: the shape and types of the payload', async (t) => {
  const base = await serve(t, await fixtures(t));
  const res = await fetch(base + '/api/atlas');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  const d = await res.json();
  assert.equal(d.v, 1);
  assert.equal(d.generatedAt, JOBS.generatedAt); // the newer of the two catalogs
  assert.deepEqual(d.checked, { internships: JOBS.generatedAt, research: RESEARCH.generatedAt });
  for (const k of ['internships', 'programs', 'labs', 'remote']) assert.equal(typeof d.totals[k], 'number', k);
  for (const k of ['internships', 'programs', 'labs']) assert.equal(typeof d.totals.placed[k], 'number', k);
  assert.ok(Array.isArray(d.topics) && d.topics.length <= 31 && d.topics.includes('software') && d.topics.includes('premed'));
  for (const c of d.cities) {
    assert.equal(c.length, 4);
    assert.ok(Number.isFinite(c[0]) && Number.isFinite(c[1]) && typeof c[2] === 'string' && /^[A-Z]{2}$/.test(c[3]));
    assert.ok(project(c[0], c[1]), `${c[2]} is on the map`);
  }
  const pts = words(d.points);
  const placed = d.totals.placed;
  assert.equal(pts.length, placed.internships + placed.programs + placed.labs);
  for (const w of pts) {
    assert.ok((w & 0x3fff) < d.cities.length, 'city index in range');
    assert.ok(((w >>> 14) & 3) <= 2, 'kind');
    const topic = (w >>> 16) & 31;
    assert.ok(topic === 31 || topic < d.topics.length, 'topic');
    assert.equal(w >>> 24, 0, 'reserved bits are zero');
  }
  assert.ok(d.land.cols > 0 && d.land.rows > 0 && typeof d.land.bits === 'string');
  assert.ok(Array.isArray(d.fresh) && d.fresh.length <= 12);
  for (const f of d.fresh) for (const k of ['id', 'title', 'company', 'city', 'state', 'remote', 'url', 'postedAt', 'checkedAt']) assert.ok(k in f, k);
});

test('/api/atlas totals equal /api/config, and only real US places are lit', async (t) => {
  const base = await serve(t, await fixtures(t));
  // One after the other: lib/datasets.mjs answers a second first-ever call before its file is read.
  const config = await fetch(base + '/api/config').then((r) => r.json());
  const d = await fetch(base + '/api/atlas').then((r) => r.json());
  assert.equal(d.totals.internships, config.internships.size);
  assert.equal(d.totals.programs, config.research.programs);
  assert.equal(d.totals.labs, config.research.labs);
  assert.equal(d.totals.remote, 1);
  // Lit: Boston, San Francisco, Austin and Seattle. Not lit: remote only, a javascript: link, Toronto, a post two years old.
  assert.equal(d.totals.placed.internships, 4);
  // The closed program is left out; the other three have places.
  assert.equal(d.totals.placed.programs, 3);
  // The lab with no city is left out and counted, never given a fake place.
  assert.equal(d.totals.placed.labs, 1);
  const names = d.cities.map((c) => `${c[2]}, ${c[3]}`);
  assert.ok(!names.includes('Toronto, ON') && !names.includes('Chicago, IL'));
  const kinds = words(d.points).map((w) => (w >>> 14) & 3);
  assert.deepEqual([0, 1, 2].map((k) => kinds.filter((x) => x === k).length), [4, 3, 1]);
});

test('/api/atlas carries no names, emails or lab titles', async (t) => {
  const base = await serve(t, await fixtures(t));
  const body = await fetch(base + '/api/atlas').then((r) => r.text());
  assert.ok(!body.includes('@'), 'no email addresses');
  for (const secret of ['Jane Zebrafish', 'Quentin Oncologist', 'Alan Turingtest', 'Secret Zeta Lab', 'Closed Person', 'Late Person'])
    assert.ok(!body.includes(secret), secret);
});

test('/api/atlas: closing soon is in the future, ascending, and links to program pages', async (t) => {
  const base = await serve(t, await fixtures(t));
  const d = await fetch(base + '/api/atlas').then((r) => r.json());
  assert.ok(d.soon.length >= 1 && d.soon.length <= 40);
  const today = day(0);
  for (const s of d.soon) {
    assert.ok(s.d >= today, 'in the future');
    assert.ok(s.c >= 0 && s.c <= 45);
    assert.ok(typeof s.t === 'string' && typeof s.h === 'string' && typeof s.u === 'string');
  }
  assert.deepEqual(d.soon.map((s) => s.d), [...d.soon.map((s) => s.d)].sort());
  const first = d.soon[0];
  assert.equal(first.d, day(10));
  assert.equal(first.c, 10);
  assert.match(first.u, /^\/programs\/.+9000001$/);
  assert.ok(!d.soon.some((s) => s.d === day(60)), 'more than 45 days away is not soon');
  assert.ok(!JSON.stringify(d.soon).includes('Closed Chemistry'));
  // The soon flag (bit 22) sits on the program that closes in 10 days only.
  assert.equal(words(d.points).filter((w) => (w >>> 22) & 1).length, 1);
});

test('/api/atlas: cache headers, ETag 304 and gzip', async (t) => {
  const base = await serve(t, await fixtures(t));
  const res = await fetch(base + '/api/atlas', { headers: { 'Accept-Encoding': 'identity' } });
  assert.equal(res.headers.get('cache-control'), 'public, max-age=600');
  const etag = res.headers.get('etag');
  assert.match(etag, /^"a1-[\w-]+"$/);
  const plain = await res.text();
  const again = await fetch(base + '/api/atlas', { headers: { 'If-None-Match': etag } });
  assert.equal(again.status, 304);
  assert.equal(await again.text(), '');
  assert.equal((await fetch(base + '/api/atlas', { headers: { 'If-None-Match': '"other"' } })).status, 200);
  // Node's fetch unzips by itself; ask with a raw request to see the bytes.
  const http = await import('node:http');
  const zipped = await new Promise((resolve, reject) => {
    http.get(base + '/api/atlas', { headers: { 'Accept-Encoding': 'gzip' } }, (r) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => resolve({ enc: r.headers['content-encoding'], vary: r.headers.vary, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
  assert.equal(zipped.enc, 'gzip');
  assert.equal(zipped.vary, 'Accept-Encoding');
  assert.equal(gunzipSync(zipped.body).toString(), plain);
  assert.equal((await fetch(base + '/api/atlas', { method: 'HEAD' })).status, 200);
});

test('GET /atlas/us.svg: a dot-matrix US symbol, cached for a day', async (t) => {
  const base = await serve(t, await fixtures(t));
  const res = await fetch(base + '/atlas/us.svg');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/svg+xml');
  assert.equal(res.headers.get('cache-control'), 'public, max-age=86400');
  const svg = await res.text();
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1000 620">/);
  assert.match(svg, /<symbol id="land" viewBox="0 0 1000 620">/);
  assert.ok(!/<script|on\w+=/i.test(svg));
  assert.ok(svg.length < 12000, `small: ${svg.length}`);
  assert.equal((await fetch(base + '/atlas/us.svg', { headers: { 'If-None-Match': res.headers.get('etag') } })).status, 304);
});

test('board rows: escaped, linked to the employer, no inline styles or scripts', async (t) => {
  const { catalog, research } = await fixtures(t);
  const atlas = createAtlas({ catalog, research, clock: () => NOW });
  const rows = await atlas.boardRows(6);
  assert.ok(rows.startsWith('<li class="ds-row" data-kind="internship" data-id="greenhouse:acme:1">'), 'freshest first');
  assert.ok(!/<script|style=|on\w+=/i.test(rows));
  assert.ok(rows.includes('&lt;script&gt;alert(1)&lt;/script&gt; Data Intern'));
  assert.ok(rows.includes('A&amp;B &quot;Co&quot; · San Francisco, CA'));
  assert.ok(rows.includes('href="https://example.com/jobs/2?a=1&amp;b=2" target="_blank" rel="noopener"'));
  assert.ok(rows.includes('<time class="ds-row-when ds-num" datetime="2026-12-22T18:00:00Z">Dec 22</time>'));
  assert.ok(!rows.includes('javascript:'), 'never a script link');
  assert.ok(!rows.includes('Toronto') && !rows.includes('Old Co') && !rows.includes('PhD Research Intern'), 'US, current and undergraduate only');
  assert.ok(rows.includes('Far Away · Remote'));
  assert.equal((rows.match(/<li /g) || []).length, 4);
  assert.equal((await atlas.boardRows(2)).match(/<li /g).length, 2);
  // A row without a safe link is not drawn at all.
  assert.equal(boardRow({ id: 'x', title: 'X', url: 'javascript:alert(1)' }), '');
});

test('the board marker: replaced when there are rows, kept when there are none', () => {
  const html = '<ol class="ds-board board-rows" id="home-board-rows"><!--atlas:board--></ol>';
  assert.equal(fillBoard(html, '<li>1</li>'), '<ol class="ds-board board-rows" id="home-board-rows"><li>1</li></ol>');
  assert.equal(fillBoard(html, ''), html);
  assert.equal(fillBoard(Buffer.from(html), '<li>2</li>'), html.replace('<!--atlas:board-->', '<li>2</li>'));
});

test('GET / keeps what Google reads, and fills the board when the page has the marker', async (t) => {
  const base = await serve(t, await fixtures(t));
  const html = await fetch(base + '/').then((r) => r.text());
  const home = html.slice(html.indexOf('id="view-home"'), html.indexOf('id="view-discover"'));
  assert.match(home, /<h1[^>]*>Internium: /);
  assert.match(home, /Internium helps students find internships/);
  assert.match(home, /Why does Internium ask for Google access\?/);
  assert.match(home, /href="\/privacy"/);
  const source = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  if (source.includes('<!--atlas:board-->')) {
    assert.ok(!html.includes('<!--atlas:board-->'), 'marker replaced');
    assert.ok(html.includes('data-id="greenhouse:acme:1"'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  }
  // Every page is still valid with empty catalogs: the marker stays and the page fills it later.
  const empty = await serve(t, await fixtures(t, { generatedAt: '', jobs: [] }, { generatedAt: '', programs: [], labs: [] }));
  const page = await fetch(empty + '/').then((r) => r.text());
  if (source.includes('<!--atlas:board-->')) assert.ok(page.includes('<!--atlas:board-->'));
  const d = await fetch(empty + '/api/atlas').then((r) => r.json());
  assert.equal(d.points, '');
  assert.deepEqual(d.fresh, []);
  assert.deepEqual(d.soon, []);
  assert.equal(d.totals.internships, 0);
});

test('topics: internships and research are filed under the chips students tap', () => {
  const t = (name) => TOPICS.indexOf(name);
  assert.equal(internshipTopic('Software Engineering Intern'), t('software'));
  assert.equal(internshipTopic('Machine Learning Intern'), t('data'));
  assert.equal(internshipTopic('Mechanical Engineering Co-op'), t('engineering'));
  assert.equal(internshipTopic('Clinical Research Intern'), t('premed'));
  assert.equal(internshipTopic('Biology Lab Intern'), t('biology'));
  assert.equal(internshipTopic('Marketing Intern'), t('marketing'));
  assert.equal(internshipTopic('Summer Intern'), NO_TOPIC);
  assert.equal(researchTopic({ title: 'REU Site: Marine Biology on the Coast' }), t('biology'));
  assert.equal(researchTopic({ title: 'REU Site: Machine Learning for Science' }), t('data'));
  assert.equal(researchTopic({ title: 'Summer research', summary: 'Public health and medicine. Public health.' }), t('premed'));
  assert.equal(researchTopic({ title: 'Training program' }, { nih: true }), t('premed'));
  assert.ok(TOPICS.length <= 31);
});

test('the payload stays small for a full catalog', () => {
  const jobs = Array.from({ length: 6000 }, (_, i) => ({ id: `g:${i}`, title: `Software Engineering Intern ${i}`, company: `Co ${i % 400}`, url: `https://example.com/${i}`, places: [{ city: ['Boston', 'Austin', 'Seattle', 'Denver', 'Chicago'][i % 5], state: ['MA', 'TX', 'WA', 'CO', 'IL'][i % 5] }], postedAt: iso(NOW - i * 60000) }));
  const { data } = buildAtlas({ generatedAt: iso(NOW), jobs }, { generatedAt: iso(NOW), programs: [], labs: [] }, NOW);
  assert.equal(data.totals.placed.internships, 6000);
  assert.ok(JSON.stringify(data).length < 80000);
});

test('geo: unproject undoes project in the lower 48, and miles measures', () => {
  for (const [lon, lat] of [[-71.06, 42.36], [-122.42, 37.77], [-97.74, 30.27], [-80.19, 25.76]]) {
    const back = unproject(...project(lon, lat));
    assert.ok(Math.abs(back[0] - lon) < 1e-6 && Math.abs(back[1] - lat) < 1e-6);
  }
  assert.equal(unproject(980, 600), null); // the sea off the Puerto Rico inset
  assert.ok(Math.abs(miles([-71.06, 42.36], [-74.01, 40.71]) - 190) < 5);
});
