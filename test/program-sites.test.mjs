// Official pages, deadlines and pay for NSF REU sites (lib/program-sites.mjs), the search box on Home,
// and sign-in inside Instagram's browser. No date may outlive its day or appear without a page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { siteFacts, siteMap, createProgramSites, longDate, tidyName } from '../lib/program-sites.mjs';
import { programResult, searchResearch } from '../lib/research.mjs';
import { createSeo, programPath } from '../lib/seo.mjs';
import { inAppBrowser } from '../public/js/in-app-browser.js';

const data = JSON.parse(await readFile(new URL('../data/program-sites.json', import.meta.url), 'utf8'));
const page = (p) => readFile(new URL(`../public/${p}`, import.meta.url), 'utf8');

test('every stored program has a web page of its own, and every date is a real one for that summer', () => {
  const rows = Object.entries(data.programs);
  assert.ok(rows.length > 100);
  assert.match(data.checked, /^\d{4}-\d{2}-\d{2}$/);
  for (const [award, x] of rows) {
    assert.match(award, /^\d{7}$/);
    const u = new URL(x.url);
    assert.ok(/^https?:$/.test(u.protocol) && !/(^|\.)(nsf|nsfetap|nih)\.gov$/.test(u.hostname), `${award} ${x.url}`);
    for (const k of ['deadline', 'review'])
      if (x[k]) {
        assert.equal(new Date(`${x[k]}T12:00:00Z`).toISOString().slice(0, 10), x[k], award);
        assert.ok(x[k] >= `${data.summer - 1}-12-01` && x[k] < `${data.summer}-06-01`, `${award} ${k} ${x[k]}`); // a few close on December 31
      }
    if (x.last) assert.ok(x.last < data.checked, award);
    if (x.checked) assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(x.checked) && x.checked > data.checked, award);
    if (x.stipend) assert.match(x.stipend, /^\$[\d,]+( stipend| a week)$/, award);
    assert.ok(Object.keys(x).every((k) => ['url', 'deadline', 'review', 'last', 'closed', 'note', 'stipend', 'checked'].includes(k)), award);
  }
});

test('a deadline that has passed becomes "closed", never a date to apply by', () => {
  const x = { url: 'https://a.example.edu/reu', deadline: '2027-02-01' };
  const before = siteFacts(x, { today: '2027-02-01', checked: '2026-12-22', summer: 2027 });
  assert.equal(before.deadline, '2027-02-01');
  assert.equal(before.closed, '');
  const after = siteFacts(x, { today: '2027-02-02', checked: '2026-12-22', summer: 2027 });
  assert.equal(after.deadline, '');
  assert.equal(after.closed, 'Applications for summer 2027 closed on February 1, 2027.');
  assert.equal(siteFacts({ url: 'javascript:alert(1)', deadline: '2027-02-01' }, { today: '2027-01-01' }), null);
  assert.equal(longDate('nonsense'), '');
  // A row read on a later day says so; the others keep the day of the whole file.
  assert.equal(before.siteChecked, '2026-12-22');
  assert.equal(siteFacts({ ...x, checked: '2026-12-23' }, { today: '2027-02-01', checked: '2026-12-22', summer: 2027 }).siteChecked, '2026-12-23');
});

test('a hand-checked row wins, unless its own date has passed', () => {
  const now = Date.parse('2027-01-20T12:00:00Z');
  const sites = { checked: '2026-12-22', summer: 2027, programs: { 1111111: { url: 'https://found.example.edu', deadline: '2027-02-01', stipend: '$7,000 stipend' }, 2222222: { url: 'https://b.example.edu', last: '2026-02-15' } } };
  const m = siteMap(sites, { checked: '2027-01-10', reu: [{ award: '1111111', url: 'https://hand.example.edu', deadline: '2027-02-05' }, { award: '2222222', url: 'https://old.example.edu', deadline: '2027-01-02' }] }, now);
  assert.equal(m.get('1111111').site, 'https://hand.example.edu');
  assert.equal(m.get('1111111').deadline, '2027-02-05');
  assert.equal(m.get('1111111').siteChecked, '2027-01-10');
  assert.equal(m.get('2222222').site, 'https://b.example.edu');
});

const award = Object.entries(data.programs).find(([, x]) => x.deadline > '2027-01-25' && x.stipend)[0];
const reu = (id, over = {}) => ({ id: `nsf-reu:${id}`, source: 'nsf-reu', title: 'Circuits of the Learning Brain', institution: 'Example University', city: 'Austin', state: 'TX', pi: 'Ada Person', url: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=1', awardUrl: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=1', summary: 'Neuroscience and the brain.', topics: `Neuroscience and the brain. ${'Students study how neural circuits in the brain change with learning. '.repeat(4)}`, start: '2025-04-01', end: '2028-03-31', ...over });
const clock = () => Date.parse('2026-12-22T12:00:00Z');

test('search results and pages show the same official page, date and pay', async () => {
  const withSites = createProgramSites({ clock });
  const raw = { generatedAt: 'x', labs: [], programs: [reu(award), reu('9999999', { title: 'Another Brain Site' })] };
  const c = await withSites(raw);
  const x = data.programs[award];
  const hit = programResult(c.programs[0], null, '');
  assert.equal(hit.url, x.url);
  assert.equal(hit.deadline, x.deadline);
  assert.ok(hit.deadlineEvidence.includes(longDate(x.deadline)) && hit.fundingEvidence.startsWith(x.stipend));
  assert.match(hit.awardUrl, /nsf\.gov/);
  const plain = programResult(c.programs[1], null, '');
  assert.match(plain.url, /nsf\.gov/);
  assert.ok(!('deadline' in plain));
  assert.equal(raw.programs[0].site, undefined, 'the catalog itself is left alone');

  // Of two equal matches, the one with a date ahead comes first.
  const same = { labs: [], programs: [reu('9999998'), reu(award)] };
  const found = searchResearch(await createProgramSites({ clock })(same), { q: 'learning brain' });
  assert.deepEqual(found.programs.results.map((r) => r.id), [`nsf-reu:${award}`, 'nsf-reu:9999998']);
  assert.equal(tidyName('ilaria berteletti'), 'Ilaria Berteletti');
  assert.equal(tidyName('Kevin McGown'), 'Kevin McGown');

  const seo = createSeo({ clock, catalog: { all: async () => ({ jobs: [] }) }, research: { all: async () => c } });
  const html = await seo.render(programPath(c.programs[0]), 'https://internium.app');
  for (const part of ['Open the official page', `<time datetime="${x.deadline}">`, 'Save with its deadline', 'data-calendar="', `We last read the program’s own page on ${longDate(x.checked || data.checked)}`, x.stipend]) assert.ok(html.includes(part), part);
  assert.ok(!html.includes('Search the web for'));
  const hub = await seo.render('/reu-programs', 'https://internium.app');
  assert.ok(hub.includes(`<a href="${programPath(c.programs[0])}">Circuits of the Learning Brain</a>`) && hub.includes('Official page') && hub.includes('class="seo-save"'));
});

test('Home starts with a search box that needs no account; the microphone fills it for guests', async () => {
  const [html, home, search] = await Promise.all(['index.html', 'js/home.js', 'js/home-search.js'].map(page));
  assert.ok(html.indexOf('id="home-search"') < html.indexOf('id="home-scan"'), 'the box comes before the map');
  assert.ok(html.includes('id="home-topics"') && html.includes('No account needed'));
  assert.ok(!home.includes('Sign in to search by voice'), 'no sign-in wall on the first thing a visitor taps');
  assert.ok(home.includes('dictate(') && search.includes("type: 'all'"));
});

test('sign-in knows the browsers inside Instagram, TikTok and Facebook, where Google refuses it', async () => {
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  assert.equal(inAppBrowser(`${ios} Instagram 400.0.0.0 (iPhone15,2)`), 'Instagram');
  assert.equal(inAppBrowser(`${ios} [FBAN/FBIOS;FBAV/500.0]`), 'Facebook');
  assert.equal(inAppBrowser(`${ios} musical_ly_38.0 BytedanceWebview/d8a21c6`), 'TikTok');
  assert.equal(inAppBrowser(`${ios} Version/19.1 Safari/604.1`), '');
  assert.equal(inAppBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0.0.0 Safari/537.36'), '');
  const profile = await page('js/profile.js');
  assert.ok(profile.includes('if (google && !app)'));
});
