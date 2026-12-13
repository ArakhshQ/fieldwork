// Photos of the people we show come only from their own page, labelled with their name (lib/photos.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server.mjs';
import { nameKey, hasName, pickPhoto, imageSize, looksLikePortrait } from '../lib/photos.mjs';
import { emailsIn, emailOnPage, nameInEmail, revealEmails, sameOrg, nsfEmail, findEmail } from '../lib/contacts.mjs';

const PAGE = 'https://bio.dartmouth.edu/people/jane-smith';
const page = (body, title = 'Jane Smith | Biology') => `<html><head><title>${title}</title></head><body><h1>${title.split(' |')[0]}</h1>${body}<p>Jane Smith is a professor of biology at Dartmouth College.</p></body></html>`;

function jpeg(width, height) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(64)]);
}
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

test('names: "Jane A. Smith", "SMITH, JANE A" and "Jane Smith, PhD" are the same person; another Jane is not', () => {
  assert.deepEqual(nameKey('Jane A. Smith'), { first: 'jane', last: 'smith' });
  assert.deepEqual(nameKey('SMITH, JANE A'), { first: 'jane', last: 'smith' });
  assert.deepEqual(nameKey('Jane Smith, PhD'), { first: 'jane', last: 'smith' });
  assert.deepEqual(nameKey('José Núñez'), { first: 'jose', last: 'nunez' });
  const who = nameKey('Jane Smith');
  assert.ok(hasName('Prof. Jane A. Smith', who) && hasName('Smith, Jane', who));
  assert.ok(!hasName('Jane Doe and Tom Smith', who), 'first and last name of two different people');
  assert.ok(!hasName('J. Smith', who), 'an initial could be anyone');
});

test('the photo is the one their page labels with their name, and nothing doubtful', () => {
  const pick = (html, name = 'Jane Smith') => pickPhoto(html, PAGE, name);
  // Their name in the alt text, the biggest size from srcset.
  let r = pick(page('<img src="/logo.png" alt="Dartmouth"><img src="/a/js-300.jpg" srcset="/a/js-300.jpg 300w, /a/js-900.jpg 900w" alt="Jane Smith">'));
  assert.equal(r.src, 'https://bio.dartmouth.edu/a/js-900.jpg');
  assert.equal(r.how, 'alt');
  // Lazy-loaded images, and only the surname on a page whose title is their full name.
  assert.equal(pick(page('<img data-src="/p/rus.jpg" src="data:," alt="Photo of Dr. Smith">')).src, 'https://bio.dartmouth.edu/p/rus.jpg');
  // ...but not on a page about someone else that merely mentions her.
  assert.equal(pick(page('<img src="/p/s.jpg" alt="Smith">', 'Lab news | Biology')), null);
  // A group photo or a long caption may show someone else.
  assert.equal(pick(page('<img src="/g.jpg" alt="Jane Smith with students">')), null);
  assert.equal(pick(page('<img src="/g.jpg" alt="Jane Smith receives the teaching award from Dean Tom Lee">')), null);
  // Someone else's photo on her page is never hers.
  assert.equal(pick(page('<img src="/t.jpg" alt="Tom Lee">')), null);
  // A file named after her, on a page about her.
  assert.equal(pick(page('<img src="/files/jsmith_headshot.jpg" alt="">')).how, 'file');
  // Two different files that both look like hers: we can't tell which, so none.
  assert.equal(pick(page('<img src="/files/jsmith.jpg"><img src="/files/jane-smith-lab.jpg">')), null);
  // The page's share image, when the page is about her; logos and placeholders never count.
  assert.equal(pick(page('<meta property="og:image" content="https://cdn.dartmouth.edu/smith-portrait.jpg">')).how, 'page');
  assert.equal(pick(page('<meta property="og:image" content="/img/dartmouth-logo.png"><img src="/img/placeholder-person.png" alt="Jane Smith">')), null);
  // A page that isn't about her at all.
  assert.equal(pick('<html><title>Jane Doe</title><img src="/x.jpg" alt="Jane Doe"></html>'), null);
});

test('sharp portraits only: big enough, not shaped like a banner, read from the file itself', () => {
  assert.deepEqual(imageSize(jpeg(400, 520)), { width: 400, height: 520 });
  assert.deepEqual(imageSize(png(300, 300)), { width: 300, height: 300 });
  assert.equal(imageSize(Buffer.from('not an image')), null);
  assert.ok(looksLikePortrait({ width: 400, height: 520 }));
  assert.ok(!looksLikePortrait({ width: 1200, height: 630 }), 'a share banner');
  assert.ok(!looksLikePortrait({ width: 80, height: 100 }), 'a blurry thumbnail');
});

test('emails: only addresses that are theirs, found in public records, never guessed', () => {
  assert.ok(nameInEmail('jane.smith', 'Jane Smith') && nameInEmail('jsmith', 'Jane Smith') && nameInEmail('smithj', 'Jane Smith') && nameInEmail('jane', 'Jane Smith'));
  assert.ok(nameInEmail('shey', 'Yu She'), 'a short surname inside the address');
  assert.ok(nameInEmail('fli', 'Fei Li') && !nameInEmail('elisa', 'Fei Li'), 'a two-letter surname only in a name shape');
  assert.ok(!nameInEmail('tlee', 'Jane Smith'));
  // A directory lists many people: only an address with her name counts there.
  const directory = 'Tom Lee, Professor, tlee@dartmouth.edu. Jane Smith, Professor, jane.smith@dartmouth.edu. Office: biology@dartmouth.edu';
  assert.deepEqual(emailsIn(directory, 'Jane Smith').map((e) => e.email), ['jane.smith@dartmouth.edu']);
  // Her own page: a netid address next to her name counts; a shared office address never does.
  assert.equal(emailsIn('Jane Smith, Professor of Biology. Email: d12345k@dartmouth.edu. Questions: info@dartmouth.edu', 'Jane Smith', { aboutThem: true })[0].email, 'd12345k@dartmouth.edu');
  assert.deepEqual(emailsIn('Jane Smith. Contact: info@dartmouth.edu', 'Jane Smith', { aboutThem: true }), []);
  assert.deepEqual(emailsIn('Jennifer Doudna, Professor. Department chair: mcbchair@berkeley.edu', 'Jennifer Doudna', { aboutThem: true }), [], 'a role address, even the only one');
  // Personal email services are never shown.
  assert.deepEqual(emailsIn('Jane Smith janesmith@gmail.com', 'Jane Smith', { aboutThem: true }), []);
  // Hidden addresses: [at]/[dot], "at … dot", mailto links, and Cloudflare's protection.
  assert.equal(emailsIn('Jane Smith: jsmith [at] dartmouth [dot] edu', 'Jane Smith')[0].email, 'jsmith@dartmouth.edu');
  assert.equal(emailsIn('Jane Smith: jsmith at dartmouth dot edu', 'Jane Smith')[0].email, 'jsmith@dartmouth.edu');
  const cf = (email, key = 0x42) => key.toString(16).padStart(2, '0') + [...email].map((c) => (c.charCodeAt(0) ^ key).toString(16).padStart(2, '0')).join('');
  const html = `<title>Jane Smith</title><h1>Jane Smith</h1><a href="mailto:d9x@dartmouth.edu">Email</a> <span data-cfemail="${cf('jane.smith@dartmouth.edu')}">[email protected]</span>`;
  assert.ok(revealEmails(html).includes('jane.smith@dartmouth.edu'));
  assert.equal(emailOnPage(html, PAGE, 'Jane Smith').email, 'jane.smith@dartmouth.edu', 'the name-shaped one wins');
  assert.equal(emailOnPage('<title>Lab</title><p>Tom Lee tlee@dartmouth.edu</p>', PAGE, 'Jane Smith'), null, 'a page that doesn’t mention her');
  assert.ok(sameOrg('Purdue University', 'Purdue University West Lafayette') && !sameOrg('University of California-Berkeley', 'University of California, San Diego'));
});

test('emails from the NSF grant record: same person, same institution, the most recent award', async () => {
  const awards = [
    { id: '1', piFirstName: 'Jane', piLastName: 'Smith', piEmail: 'jsmith@old.edu', awardeeName: 'Stanford University', date: '05/01/2026' },
    { id: '2', piFirstName: 'Jane', piLastName: 'Smith', piEmail: 'jane.smith@dartmouth.edu', awardeeName: 'Dartmouth College', date: '01/15/2025' },
    { id: '3', piFirstName: 'Janet', piLastName: 'Smith', piEmail: 'janet@dartmouth.edu', awardeeName: 'Dartmouth College', date: '03/01/2026' },
  ];
  let asked = '';
  const fetchImpl = async (url) => {
    asked = String(url);
    return new Response(JSON.stringify({ response: { award: awards } }));
  };
  const r = await nsfEmail('Jane Smith', 'Dartmouth College', { fetchImpl });
  assert.equal(r.email, 'jane.smith@dartmouth.edu');
  assert.equal(r.from, 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=2');
  assert.match(asked, /pdPIName=jane\+smith/i);
  assert.equal(await nsfEmail('Jane Smith', 'Harvard University', { fetchImpl }), null, 'not at her institution: nothing');
  // findEmail tries their page first, then the grant, then (deep only) a directory search.
  const searched = [];
  const web = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('api.nsf.gov') || u.includes('orcid.org')) return new Response(JSON.stringify({ response: { award: [] } }));
    if (u.includes('tavily')) {
      searched.push(JSON.parse(init.body).query);
      return new Response(JSON.stringify({ results: [{ url: 'https://www.dartmouth.edu/directory', title: 'Directory', raw_content: 'Dartmouth College directory. Jane Smith, Biology, jane.smith@dartmouth.edu' }] }));
    }
    return new Response('', { status: 404 });
  };
  assert.equal(await findEmail({ name: 'Jane Smith', org: 'Dartmouth College' }, { fetchImpl: web, tavilyKey: 'k' }), null, 'no paid search unless deep');
  const deep = await findEmail({ name: 'Jane Smith', org: 'Dartmouth College' }, { fetchImpl: web, tavilyKey: 'k', deep: true });
  assert.deepEqual([deep.email, deep.source], ['jane.smith@dartmouth.edu', 'directory']);
  assert.deepEqual(searched, ['"Jane Smith" Dartmouth College email']);
});

function world({ html = page('<img src="/img/smith.jpg" alt="Jane Smith"> <a href="mailto:jane.smith@dartmouth.edu">Email</a> <a href="https://www.linkedin.com/in/jane-smith-bio">LinkedIn</a>'), image = jpeg(400, 500), search = [], linkedin = [], nsf = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    calls.push(u.href);
    const json = (b) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } });
    if (u.hostname === 'api.tavily.com') {
      const body = JSON.parse(init.body);
      return json({ results: body.include_domains?.includes('linkedin.com') ? linkedin : search });
    }
    if (u.hostname === 'api.nsf.gov') return json({ response: { award: nsf } });
    if (u.hostname === 'pub.orcid.org') return json({ email: [] });
    if (u.pathname.startsWith('/img/')) return new Response(image, { headers: { 'Content-Type': 'image/jpeg' } });
    if (u.pathname === '/moved') return new Response(null, { status: 302, headers: { Location: 'https://intranet.corp/secret' } });
    return new Response(html, { headers: { 'Content-Type': 'text/html' } });
  };
  // Every test name points to a public address, except the one that tries to reach a private network.
  const lookup = async (host) => [{ address: host === 'sneaky.dartmouth.edu' ? '10.0.0.5' : '129.170.1.1' }];
  return { fetchImpl, lookup, calls };
}

async function serve(t, w, env = {}) {
  const app = createApp({ env, fetchImpl: w.fetchImpl, lookup: w.lookup });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  return (path) => fetch(base + path);
}
const q = (o) => `/api/person?${new URLSearchParams(o)}`;

test('the person route: their page in; photo, email and LinkedIn out; the photo signed and never stored', async (t) => {
  const w = world();
  const get = await serve(t, w);
  const found = await (await get(q({ name: 'Jane Smith', org: 'Dartmouth College', page: PAGE }))).json();
  assert.equal(found.photo.host, 'dartmouth.edu', 'the credit names the university');
  assert.equal(found.photo.from, PAGE);
  assert.equal(found.photo.width, 400);
  assert.deepEqual(found.email, { address: 'jane.smith@dartmouth.edu', from: PAGE, source: 'page' });
  assert.equal(found.linkedin, 'https://www.linkedin.com/in/jane-smith-bio');
  const img = await get(found.photo.src);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.match(img.headers.get('content-security-policy'), /sandbox/);
  assert.equal(Buffer.from(await img.arrayBuffer()).length, jpeg(400, 500).length);
  // The image route fetches only images we checked: no open proxy.
  const forged = found.photo.src.replace(/u=[^&]+/, `u=${encodeURIComponent('https://evil.example.com/x.jpg')}`);
  assert.equal((await get(forged)).status, 404);
  // Only official sites (.edu, .org, .gov) count as their own page, and never a private network.
  assert.equal((await (await get(q({ name: 'Jane Smith', page: 'https://janesmith-fans.com/me' }))).json()).photo, null);
  assert.equal((await (await get(q({ name: 'Jane Smith', page: 'https://sneaky.dartmouth.edu/p' }))).json()).photo, null);
  assert.equal((await (await get(q({ name: 'Jane Smith', page: 'https://bio.dartmouth.edu/moved' }))).json()).photo, null);
  assert.ok(!w.calls.some((c) => c.includes('intranet.corp')), 'a redirect to an internal name is not followed');
});

test('a banner or a tiny image is not shown, and anyone can opt out of photos', async (t) => {
  const banner = await serve(t, world({ image: jpeg(1200, 630) }));
  const r = await (await banner(q({ name: 'Jane Smith', page: PAGE }))).json();
  assert.equal(r.photo, null);
  assert.equal(r.page, PAGE, 'we still found their page');
  const out = await serve(t, world(), { PHOTO_OPT_OUT: 'Tom Lee, Jane Smith' });
  assert.equal((await (await out(q({ name: 'Jane Smith', page: PAGE }))).json()).photo, null);
});

test('without their page: one web search for it; opening details searches for what is still missing', async (t) => {
  const ask = q({ name: 'Jane Smith', org: 'Dartmouth College' });
  // No search key: no web search, but the free NSF record still gives the email.
  const nsf = [{ id: '9', piFirstName: 'Jane', piLastName: 'Smith', piEmail: 'jsmith@dartmouth.edu', awardeeName: 'Dartmouth College', date: '01/02/2026' }];
  const free = await (await (await serve(t, world({ nsf })))(ask)).json();
  assert.deepEqual([free.page, free.photo, free.email.address, free.email.source], ['', null, 'jsmith@dartmouth.edu', 'grant']);
  // With search: their page (never LinkedIn's), then what's on it.
  const bare = page('<img src="/img/smith.jpg" alt="Jane Smith">');
  const w = world({
    html: bare,
    search: [{ url: 'https://www.linkedin.com/in/janesmith', title: 'Jane Smith', content: '' }, { url: PAGE, title: 'Jane Smith | Biology', content: 'Jane Smith, Dartmouth', raw_content: 'Jane Smith, Dartmouth College, Biology. jane.smith@dartmouth.edu' }],
    linkedin: [{ url: 'https://www.linkedin.com/in/jane-smith-42', title: 'Jane Smith - Professor - Dartmouth College | LinkedIn', content: '' }],
  });
  const get = await serve(t, w, { TAVILY_API_KEY: 'tvly-test' });
  const quick = await (await get(ask)).json();
  assert.equal(quick.page, PAGE);
  assert.ok(quick.photo.src.startsWith('/api/photo/image?'));
  assert.equal(quick.email, null, 'nothing on the page, no grant: no email yet, and none made up');
  assert.equal(quick.linkedin, '');
  assert.ok(!w.calls.some((c) => c.includes('linkedin.com')), 'LinkedIn pages are never fetched');
  const tavily = () => w.calls.filter((c) => c.includes('tavily')).length;
  assert.equal(tavily(), 1, 'the list costs one search');
  await get(ask);
  assert.equal(tavily(), 1, 'asked again: from memory');
  // More info: a directory search for the email and a LinkedIn search, once.
  const full = await (await get(`${ask}&deep=1`)).json();
  assert.deepEqual([full.email.address, full.email.source], ['jane.smith@dartmouth.edu', 'directory']);
  assert.equal(full.linkedin, 'https://www.linkedin.com/in/jane-smith-42');
  assert.equal(tavily(), 3);
  await get(`${ask}&deep=1`);
  assert.equal(tavily(), 3, 'from memory');
  // Same name at another university: not her.
  const other = world({ search: [{ url: 'https://bio.stanford.edu/jane-smith', title: 'Jane Smith', content: 'Jane Smith' }], html: bare.replace('Dartmouth College', 'Stanford University') });
  const get2 = await serve(t, other, { TAVILY_API_KEY: 'tvly-test' });
  const no = await (await get2(ask)).json();
  assert.deepEqual([no.photo, no.page], [null, '']);
});

test('cards: the professor and photo in the result list; email, LinkedIn and page in More info, only when found', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const connect = read('public/js/connect.js');
  assert.match(connect, /personPhoto\(\{ name: p\.name, org: p\.institution, page: p\.page, orcid: p\.orcid \}/);
  for (const gone of ['Find on LinkedIn', 'No public email', 'Check it’s them', 'check their page']) assert.ok(!connect.includes(gone), gone);
  const cards = read('public/js/cards.js');
  assert.match(cards, /personPhoto\(person, \{ size: 'sm', watch: row \}\)/, 'looked up when the card scrolls into view');
  assert.match(cards, /contactLinks\(person, \{ known: \{ email: r\.email/);
  const photo = read('public/js/person-photo.js');
  assert.ok(photo.includes("'Not them?'") && photo.includes('Photo: ${p.host}'), 'credited, and easy to hide');
  assert.match(read('server.mjs'), /img-src 'self' data: blob:/);
  assert.match(read('scripts/collect-research.mjs'), /piEmail/);
});
