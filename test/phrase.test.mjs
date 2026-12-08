import test from 'node:test';
import assert from 'node:assert/strict';
import { readPhrase, withPhrase } from '../lib/phrase.mjs';
import { searchCatalog } from '../lib/internships.mjs';
import { createApp } from '../server.mjs';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const read = (q) => Object.fromEntries(Object.entries(readPhrase(q, NOW)).filter(([k, v]) => v || k === 'q'));
const JOBS = [
  ['swe', 'Software Engineer Intern (Summer 2027)', 'Acme', 'New York', 'NY'],
  ['phd', 'Software Engineer Intern (PhD)', 'Acme', 'Boston', 'MA'],
  ['lib', 'Library Science Intern', 'Acme', 'Boston', 'MA'],
  ['sec', 'Enterprise Security Intern', 'Acme', 'Boston', 'MA'],
  ['social', 'Social Media Intern', 'Acme', 'Boston', 'MA'],
  ['mech', 'Mechanical Engineering Intern', 'Acme', 'Boston', 'MA'],
  ['ops', 'Office Intern', 'Bright AI', 'Boston', 'MA'],
].map(([id, title, company, city, state]) => ({ id, title, company, url: `https://x.io/${id}`, places: [{ city, state }], season: /2027/.test(title) ? 'Summer 2027' : '', team: '', postedAt: '' }));
const ids = (q) => searchCatalog({ jobs: JOBS }, withPhrase({ q }, NOW).query).results.map((r) => r.id).sort();

test('a phrase typed the way people type it becomes topic, level, season and place', () => {
  assert.deepEqual(read('internships on computer science for undergrad'), { q: 'computer science', level: 'Undergraduate' });
  assert.deepEqual(read('Marketing internships NYC summer 2027'), { q: 'marketing', season: 'Summer 2027', city: 'New York', state: 'New York' });
  assert.deepEqual(read('remote data science internships for college students'), { q: 'data science', level: 'Undergraduate', remote: true });
  assert.deepEqual(read('nursing internships in texas'), { q: 'nursing', state: 'Texas' });
  assert.deepEqual(read('supply chain internships charlotte nc'), { q: 'supply chain', city: 'Charlotte', state: 'North Carolina' });
  assert.deepEqual(read('internships in portland oregon'), { q: '', city: 'Portland', state: 'Oregon' });
  assert.deepEqual(read('spring biology internships'), { q: 'biology', season: 'Spring 2027' });
});

test('names that only look like places, levels or old seasons are left alone', () => {
  assert.equal(read('boston university biology').city, undefined);
  assert.equal(read('boston college biology').level, undefined);
  assert.equal(read('software internships near me').state, undefined, '“me” isn’t Maine');
  assert.equal(read('summer 2025 internships').season, undefined);
  assert.equal(read('remote sensing research').remote, undefined);
});

test('what the student already picked wins over the words', () => {
  const { query, understood } = withPhrase({ q: 'biology internships in boston summer 2027', state: 'Ohio', season: 'Fall 2027' }, NOW);
  assert.equal(query.state, 'Ohio');
  assert.equal(query.city, undefined);
  assert.equal(query.season, 'Fall 2027');
  assert.deepEqual(understood, { season: '', remote: false, city: '', state: '' });
});

test('a field finds its roles, not roles that share a word or some letters', () => {
  assert.deepEqual(ids('internships on computer science for undergrad'), ['sec', 'swe']);
  assert.deepEqual(ids('cybersecurity internships for college students'), ['sec']);
  assert.deepEqual(ids('internships for pre med students'), [], '“med” isn’t “media”');
  assert.deepEqual(ids('mechanical engineering internships'), ['mech']);
  assert.deepEqual(ids('ai internships'), [], 'a company called Something AI doesn’t count');
  assert.deepEqual(ids('civil engineering internships'), ['mech', 'phd', 'swe'], 'nothing exact: related engineering roles');
});

test('a list page fills its phrase into a search that opens in the app', async (t) => {
  const jobs = Array.from({ length: 9 }, (_, i) => ({ ...JOBS[0], id: `j${i}`, title: `Software Engineer Intern ${i} (Summer 2027)`, url: `https://x.io/${i}` }));
  const data = { generatedAt: '2026-12-08T08:00:00Z', jobs };
  const app = createApp({ env: { SITE_URL: '' }, clock: () => NOW, catalog: { all: async () => data, info: async () => ({}), search: async (p) => searchCatalog(data, p) } });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const html = await fetch(`${base}/internships/computer-science`).then((r) => r.text());
  assert.match(html, /<title>Computer Science Internships for Undergraduates \(Summer 2027\)<\/title>/);
  assert.match(html, /<form class="seo-search" action="\/#discover" method="get"/);
  const phrase = html.match(/name="q" type="search" value="([^"]+)"/)[1];
  const found = await fetch(`${base}/api/internships?q=${encodeURIComponent(`${phrase} in new york`)}`).then((r) => r.json());
  assert.equal(found.total, 9);
  assert.deepEqual(found.understood, { season: '', remote: false, city: 'New York', state: 'New York' });
});
