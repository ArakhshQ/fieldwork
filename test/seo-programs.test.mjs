// Pages for what people search by name: one program, one state, one narrower subject, the pre-med
// list and the tracker template. Nothing here may invent a date, an address or a contact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server.mjs';
import { createSeo, programPath, programAbout, stateSlug, stillOpen, MIN_ENTRIES } from '../lib/seo.mjs';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const LONG = 'Each summer ten undergraduates join faculty mentors to study how neural circuits in the brain change with learning. Students design an experiment, collect and analyze data, and present a poster. Housing and a stipend are provided for the ten weeks of the program.';
let n = 0;
const reu = (over = {}) => ({
  id: `nsf-reu:${2400000 + ++n}`,
  source: 'nsf-reu',
  title: 'REU Site: Circuits of the Learning Brain'.replace('REU Site: ', ''),
  institution: 'Trustees of Example University',
  city: 'Austin',
  state: 'TX',
  pi: 'Ada Person',
  email: 'ada@example.edu',
  url: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=1',
  awardUrl: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=1',
  summary: `${LONG.slice(0, 120)}…`,
  topics: `Circuits of the Learning Brain REU SITES ${LONG} A final sentence that was cut off in the mid…`,
  start: '2025-04-01',
  end: '2028-03-31',
  ...over,
});
const nih = (over = {}) => reu({ id: `nih-r25:R25XX${++n}`, source: 'nih-r25', title: 'Summer Cancer Research Program for Undergraduates', url: 'https://reporter.nih.gov/project-details/1', awardUrl: 'https://reporter.nih.gov/project-details/1', ...over });
const job = (i, over = {}) => ({ id: `j${i}`, title: `Software Engineer Intern ${i} (Summer 2027)`, company: `Acme ${i % 3}`, url: `https://jobs.example.com/${i}`, places: [{ city: i % 2 ? 'Austin' : 'Dallas', state: 'TX' }], remote: false, season: 'Summer 2027', postedAt: '2026-12-01T00:00:00Z', ...over });

const seoFor = ({ programs = [], jobs = [], curated } = {}) =>
  createSeo({
    clock: () => NOW,
    catalog: { all: async () => ({ generatedAt: '2026-12-17T08:00:00Z', boardsOk: 3, jobs }) },
    research: { all: async () => ({ generatedAt: '2026-12-16T08:00:00Z', programs, labs: [] }) },
    ...(curated ? { curatedFile: curated } : {}),
  });
const paths = async (seo) => [...(await seo.sitemap('https://internium.app')).matchAll(/<loc>https:\/\/internium\.app([^<]*)<\/loc>/g)].map((m) => m[1]);

test('a program has its own address that keeps the school, the name and the award number', () => {
  const r = reu({ id: 'nsf-reu:2244460', title: ', Mind, Brain & Behavior', institution: 'Emory University' });
  assert.equal(programPath(r), '/programs/emory-university-mind-brain-and-behavior-2244460');
  assert.equal(programPath({ ...r, id: '' }), '');
  assert.ok(programPath(reu({ title: 'A very long name '.repeat(12) })).length < 100);
  assert.equal(stateSlug('NY'), 'new-york');
  assert.equal(stateSlug('ZZ'), '');
});

test('the description is whole sentences from the record, without the title in front', () => {
  const text = programAbout(reu());
  assert.ok(text.startsWith('Each summer ten undergraduates') && text.endsWith('weeks of the program.'), text);
  assert.equal(programAbout({ summary: 'Short.', topics: 'x' }), 'Short.');
});

test('a program page says what the record says, labels what it doesn’t know, and can be saved', async () => {
  const r = reu();
  const seo = seoFor({ programs: [r, reu({ title: 'Robots in the Wild', pi: 'Bo Other' }), nih()] });
  const html = await seo.render(programPath(r), 'https://internium.app');
  assert.match(html, /<title>Example University REU: Circuits of the Learning Brain<\/title>/);
  // The h1 reads as the whole name; on screen the parts are split, but the words and their order are the same.
  assert.equal(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1].replace(/<[^>]+>/g, ''), 'Circuits of the Learning Brain, Example University');
  for (const part of ['Austin, TX', 'Led by Ada Person', 'Not in the award record', 'April 2025 to March 2028', 'Each summer ten undergraduates', 'From the National Science Foundation record', 'The grant record doesn’t give its web address', 'https://etap.nsf.gov/', 'More programs at Example University', 'Robots in the Wild', 'href="/pricing"'])
    assert.ok(html.includes(part), part);
  assert.ok(!html.includes('ada@example.edu'), 'the lead’s email is not printed on a public page');
  const twice = reu({ title: 'Astrophysics REU at Example University' });
  assert.match(await seoFor({ programs: [twice] }).render(programPath(twice), 'https://internium.app'), /<title>Astrophysics REU at Example University \| Internium<\/title>/);
  assert.match(html, /name="robots" content="index, follow/);
  const saved = JSON.parse(html.match(/data-save="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
  assert.equal(saved.id, r.id);
  assert.equal(saved.title, 'Circuits of the Learning Brain');
  assert.match(saved.url, /^https:\/\/www\.nsf\.gov\//);
  assert.equal(saved.kind, 'Summer research program');
  assert.ok(!('email' in saved));
  // The page leads with the glance card, then the program file (each fact with its source), what students do,
  // the free email, what Internium does, and how to apply.
  const at = (s) => html.indexOf(s);
  assert.ok(at('class="seo-glance"') > 0 && at('class="seo-glance"') < at('class="seo-facts"'), 'facts as tiles first');
  assert.ok(at('class="seo-facts"') < at('<h2>What students work on') && at('<h2>What students work on') < at('data-draft=') && at('data-draft=') < at('class="seo-offers"') && at('class="seo-offers"') < at('<h2>How to apply'), 'then the file, what students do, the email, the offers and how to apply');
  assert.ok(html.includes('Write to Dr. Person in a minute'));
  assert.ok(html.includes('Dear Dr. Person,') && html.includes('[your college]'), 'the email is on the page before anyone types');
  assert.ok(html.includes('NSF REU</span>') && html.includes('Summer 2027</span>'), 'chips above the name');
  for (const tag of ['>Free<', '>Free account<', '>2 free a month<', '>Pro<']) assert.ok(html.includes(tag), tag);
  assert.equal(html.match(/data-save="/g).length, 2);
  assert.ok(html.includes('Find programs like this'));
  assert.ok((await paths(seo)).includes(programPath(r)));
  assert.equal(await seo.render('/programs/nothing-here-1', 'https://internium.app'), null);
});

test('a record with almost nothing to say gets a page but stays out of search', async () => {
  const thin = reu({ summary: 'A summer program.', topics: 'A summer program.' });
  const seo = seoFor({ programs: [thin] });
  assert.match(await seo.render(programPath(thin), 'https://internium.app'), /content="noindex, follow"/);
  assert.ok(!(await paths(seo)).includes(programPath(thin)));
});

test('an NIH program page is labelled as one and doesn’t borrow NSF’s rules', async () => {
  const r = nih();
  const html = await seoFor({ programs: [r] }).render(programPath(r), 'https://internium.app');
  assert.match(html, /funded by the National Institutes of Health/);
  assert.match(html, /Each program sets this/);
  assert.ok(!html.includes('NSF’s REU funds') && !html.includes('etap.nsf.gov'));
});

test('a hand-checked row that names its award puts the site, deadline and stipend on that program’s page', async (t) => {
  const r = reu({ id: 'nsf-reu:2548462' });
  const file = new URL(`./.curated-${process.pid}.json`, import.meta.url);
  const { writeFile, rm } = await import('node:fs/promises');
  await writeFile(file, JSON.stringify({ checked: '2026-12-07', reu: [{ award: '2548462', deadline: '2027-03-15', name: 'Neuro REU', host: 'Example University', city: 'Austin', state: 'TX', field: 'Neuroscience', pages: ['neuroscience'], stipend: '$7,000 stipend', url: 'https://neuro.example.edu/reu' }, { award: '2548462', deadline: '2026-01-01', name: 'Old', host: 'x', state: 'TX', pages: [], url: 'https://old.example.edu' }], highSchool: [] }));
  t.after(() => rm(file, { force: true }));
  const html = await seoFor({ programs: [r], curated: file }).render(programPath(r), 'https://internium.app');
  for (const part of ['href="https://neuro.example.edu/reu"', 'Open the official page', '<time datetime="2027-03-15">March 15, 2027</time>', '$7,000 stipend', 'December 7, 2026']) assert.ok(html.includes(part), part);
  assert.ok(!html.includes('Not in the award record') && !html.includes('old.example.edu'));
  const saved = JSON.parse(html.match(/data-save="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
  assert.equal(saved.url, 'https://neuro.example.edu/reu');
  assert.equal(saved.deadline, '2027-03-15');
});

test('a state with enough programs gets its own list, by field; a state with few stays out of search', async () => {
  const texas = Array.from({ length: MIN_ENTRIES }, (_, i) => reu({ title: i % 2 ? `Brain Circuits ${i}` : `Organic Chemistry ${i}`, institution: `School ${i}` }));
  const seo = seoFor({ programs: [...texas, reu({ state: 'WY', city: 'Laramie' })], jobs: Array.from({ length: MIN_ENTRIES }, (_, i) => job(i)) });
  const map = await paths(seo);
  assert.ok(map.includes('/reu-programs/in/texas') && !map.includes('/reu-programs/in/wyoming'));
  const html = await seo.render('/reu-programs/in/texas', 'https://internium.app');
  assert.match(html, /<title>REU Programs in Texas \(Summer 2027\) \| Internium<\/title>/);
  for (const part of [`${MIN_ENTRIES} paid summer research programs`, 'id="chemistry"', 'id="psychology-neuroscience"', 'Brain Circuits 1', `href="${programPath(texas[0])}"`, '/internships/in/texas', 'You don’t have to live in Texas']) assert.ok(html.includes(part), part);
  assert.match(await seo.render('/reu-programs/in/wyoming', 'https://internium.app'), /content="noindex, follow"/);
  assert.equal(await seo.render('/reu-programs/in/narnia', 'https://internium.app'), null);
  const hub = await seo.render('/reu-programs', 'https://internium.app');
  assert.ok(hub.includes('href="/reu-programs/in/texas"') && hub.includes(`<title>${MIN_ENTRIES + 1} REU Programs for Summer 2027: Deadlines by Field</title>`));
});

test('internships have a page per state with real roles grouped by city', async () => {
  const seo = seoFor({ jobs: [...Array.from({ length: MIN_ENTRIES }, (_, i) => job(i)), job(99, { places: [{ city: 'Boise', state: 'ID' }] })] });
  const map = await paths(seo);
  assert.ok(map.includes('/internships/in/texas') && !map.includes('/internships/in/idaho'));
  const html = await seo.render('/internships/in/texas', 'https://internium.app');
  assert.match(html, /<title>Internships in Texas for College Students \(2027\) \| Internium<\/title>/);
  for (const part of ['Internships in Austin, TX', 'Internships in Dallas, TX', `${MIN_ENTRIES} open roles at 3 employers in Texas`, 'https://jobs.example.com/1', 'Scout my city']) assert.ok(html.includes(part), part);
  assert.ok(!/JobPosting/.test(html));
  assert.ok((await seo.render('/internships-near-me', 'https://internium.app')).includes('href="/internships/in/texas"'));
});

test('a narrower subject gets a page only when enough programs are really about it', async () => {
  const brain = Array.from({ length: MIN_ENTRIES }, (_, i) => reu({ title: `Neuroscience of Memory ${i}`, institution: `School ${i}` }));
  const seo = seoFor({ programs: brain });
  const map = await paths(seo);
  assert.ok(map.includes('/reu-programs/neuroscience') && !map.includes('/reu-programs/astronomy'));
  const html = await seo.render('/reu-programs/neuroscience', 'https://internium.app');
  assert.match(html, /<title>Neuroscience REU Programs for Summer 2027 \| Internium<\/title>/);
  assert.ok(html.includes('Neuroscience REU programs in Texas') && html.includes('name the one or two labs'));
  assert.match(await seo.render('/reu-programs/astronomy', 'https://internium.app'), /content="noindex, follow"/);
});

test('the pre-med page leads with checked deadlines, files NIH programs by area and state, and drops past dates', async () => {
  const data = JSON.parse(await readFile(new URL('../data/programs.json', import.meta.url), 'utf8'));
  assert.ok(data.premed.length >= 12 && /^20\d\d-\d\d-\d\d$/.test(data.premedChecked));
  for (const r of data.premed) {
    assert.match(r.url, /^https:\/\//, r.name);
    assert.match(r.deadline, /^2027-\d\d-\d\d$/, r.name);
    assert.ok(r.host && r.place && r.who && r.pay && ['research', 'clinical'].includes(r.kind), r.name);
  }
  assert.equal(stillOpen(data.premed, Date.parse('2027-03-01')).length, 0);
  for (const r of data.reu.filter((x) => x.award)) assert.match(r.award, /^\d{7}$/, r.name);
  const programs = [nih(), nih({ title: 'Kidney Disease Summer Research for Undergraduates', state: 'OH', city: 'Columbus' }), nih({ title: 'Undergraduate Training in Rural Health', summary: 'For undergraduates.', topics: 'For undergraduates.' })];
  const html = await seoFor({ programs }).render('/summer-research-programs/pre-med', 'https://internium.app');
  assert.match(html, /<title>Pre-Med Summer Programs and Internships for Undergraduates 2027<\/title>/);
  for (const part of ['NIH Summer Internship Program (SIP)', '<time datetime="2027-01-26">January 26, 2027</time>', 'December 17, 2026', 'id="cancer"', 'id="diabetes-kidney"', 'id="general"', 'id="in-ohio"', 'id="gap-year"', 'Medical scribe', `href="${programPath(programs[0])}"`]) assert.ok(html.includes(part), part);
  assert.ok(!/SHPEP/.test(html), 'a program that has ended is not listed');
});

test('the tracker page offers a real Excel template, and the save button works from the shared page script', async (t) => {
  const app = createApp({ env: { SITE_URL: 'https://internium.app' }, clock: () => NOW, catalog: { all: async () => ({ jobs: [] }), info: async () => ({}), search: async () => ({}) }, research: { all: async () => ({ programs: [], labs: [] }), info: async () => ({}), search: async () => ({}) } });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const file = await fetch(`${base}/internship-tracker.xlsx`);
  assert.equal(file.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0), 0x04034b50, 'an .xlsx is a zip');
  for (const part of ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'Hours log', 'Saved,Preparing,Applied,Interview,Offer,Closed']) assert.ok(bytes.includes(part), part);
  const page = await (await fetch(`${base}/internship-application-tracker`)).text();
  assert.match(page, /<title>Internship Tracker Template: Free Excel and Google Sheets<\/title>/);
  assert.ok(page.includes('href="/internship-tracker.xlsx"') && page.includes('href="/internship-tracker.csv"') && page.includes('Tracking internship hours'));
  const script = await readFile(new URL('../public/js/site.js', import.meta.url), 'utf8');
  assert.ok(script.includes("'fieldwork-live-saved'") && script.includes('button[data-save]') && script.includes('savedAt'));
});

test('the free email on a program page: the person’s name, the program, and blanks only the visitor fills', async () => {
  const { emailDraft, lastName } = await import('../lib/seo.mjs');
  assert.equal(lastName('Ioannis Kymissis'), 'Kymissis');
  assert.equal(lastName('Martin Luther King, Jr.'), 'King');
  assert.equal(lastName('Plato'), '');
  const t = emailDraft({ name: 'NanoNYC', host: 'Columbia University', pi: 'Ioannis Kymissis', topic: 'chemistry', year: 2027 });
  assert.equal(t.subject, 'Question about NanoNYC (summer 2027)');
  assert.equal(t.lines[0], 'Dear Dr. Kymissis,');
  assert.match(t.lines[1], /\{first\}.*\{year\}.*\{major\}.*\{school\}.*NanoNYC at Columbia University for summer 2027, and the program’s focus on chemistry/);
  const team = emailDraft({ name: 'Ocean Lab', host: 'Example University', pi: '', topic: '', year: 2027 });
  assert.equal(team.lines[0], 'Dear Ocean Lab team,');
  assert.doesNotMatch(team.lines[1], /focus on/);
  // Only the four blanks are the visitor's; the page script fills them in the browser and sends nothing.
  for (const l of t.lines) assert.deepEqual([...l.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !['first', 'year', 'major', 'school'].includes(k)), []);
  const script = await readFile(new URL('../public/js/site.js', import.meta.url), 'utf8');
  const part = script.slice(script.indexOf('[data-draft]'));
  assert.doesNotMatch(part, /fetch\(|sendBeacon|localStorage\.setItem/, 'the draft never leaves the page');
});

test('REU list pages say what Internium does after the deadlines and before the list', async () => {
  const programs = Array.from({ length: 12 }, (_, i) => reu({ title: `Chemistry of Things ${i}`, topics: `Chemistry of Things ${i} REU SITES ${LONG} chemistry` }));
  const seo = seoFor({ programs });
  for (const path of ['/reu-programs', '/reu-programs/chemistry']) {
    const html = await seo.render(path, 'https://internium.app');
    assert.ok(html.includes('class="seo-offer"') && html.indexOf('class="seo-offer"') < html.indexOf(path === '/reu-programs' ? '<h2>By field' : 'class="seo-list'), path);
    const dates = html.indexOf('class="seo-table seo-dates"');
    assert.ok(dates < 0 || dates < html.indexOf('class="seo-offer"'), `${path}: the deadlines come first`);
    assert.equal(html.match(/class="seo-offer"/g).length, 1);
    assert.ok(html.includes('Email the director, free') && html.includes('href="/pricing"'), path);
  }
});
