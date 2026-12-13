// Photos of the people we show come only from their own page, labelled with their name (lib/photos.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server.mjs';
import { nameKey, hasName, pickPhoto, imageSize, looksLikePortrait } from '../lib/photos.mjs';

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

function world({ html = page('<img src="/img/smith.jpg" alt="Jane Smith">'), image = jpeg(400, 500), search = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    calls.push(u.href);
    if (u.hostname === 'api.tavily.com') return new Response(JSON.stringify({ results: search }), { headers: { 'Content-Type': 'application/json' } });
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

test('the photo route: their page in, a signed photo out, passed through without being stored', async (t) => {
  const w = world();
  const get = await serve(t, w);
  const q = (o) => `/api/photo?${new URLSearchParams(o)}`;
  const found = await (await get(q({ name: 'Jane Smith', org: 'Dartmouth College', page: PAGE }))).json();
  assert.equal(found.photo.host, 'dartmouth.edu', 'the credit names the university');
  assert.equal(found.photo.from, PAGE);
  assert.equal(found.photo.width, 400);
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

test('a banner or a tiny image is not shown, and anyone can opt out', async (t) => {
  const banner = await serve(t, world({ image: jpeg(1200, 630) }));
  const q = `/api/photo?${new URLSearchParams({ name: 'Jane Smith', page: PAGE })}`;
  const r = await (await banner(q)).json();
  assert.equal(r.photo, null);
  assert.equal(r.page, PAGE, 'we still found their page');
  const out = await serve(t, world(), { PHOTO_OPT_OUT: 'Tom Lee, Jane Smith' });
  assert.equal((await (await out(q)).json()).photo, null);
});

test('without their page: a web search, but only an official page that names them at their institution', async (t) => {
  const q = `/api/photo?${new URLSearchParams({ name: 'Jane Smith', org: 'Dartmouth College' })}`;
  // No search key: nothing is looked up.
  assert.deepEqual(await (await (await serve(t, world()))(q)).json(), { photo: null, page: '' });
  const w = world({ search: [{ url: 'https://www.linkedin.com/in/janesmith', title: 'Jane Smith', content: '' }, { url: PAGE, title: 'Jane Smith | Biology', content: 'Jane Smith, Dartmouth' }] });
  const get = await serve(t, w, { TAVILY_API_KEY: 'tvly-test' });
  const r = await (await get(q)).json();
  assert.equal(r.page, PAGE);
  assert.ok(r.photo.src.startsWith('/api/photo/image?'));
  assert.ok(!w.calls.some((c) => c.includes('linkedin.com')), 'LinkedIn is never fetched');
  // Asked again: from memory, no new search.
  const searches = w.calls.filter((c) => c.includes('tavily')).length;
  await get(q);
  assert.equal(w.calls.filter((c) => c.includes('tavily')).length, searches);
  // Same name at another university: not her.
  const other = world({ search: [{ url: 'https://bio.stanford.edu/jane-smith', title: 'Jane Smith', content: 'Jane Smith' }], html: page('<img src="/img/s.jpg" alt="Jane Smith">').replace('Dartmouth College', 'Stanford University') });
  const get2 = await serve(t, other, { TAVILY_API_KEY: 'tvly-test' });
  assert.equal((await (await get2(q)).json()).photo, null);
});

test('cards show the photo: Connect people, and the professor when a lab or program card is opened', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.match(read('public/js/connect.js'), /personPhoto\(\{ name: p\.name, org: p\.institution, page: p\.page \}\)/);
  const cards = read('public/js/cards.js');
  assert.match(cards, /addEventListener\(\s*'toggle'/);
  assert.match(cards, /personPhoto\(person/);
  const photo = read('public/js/person-photo.js');
  assert.ok(photo.includes("'Not them?'") && photo.includes('Photo: ${p.host}'), 'credited, and easy to hide');
  assert.match(read('server.mjs'), /img-src 'self' data: blob:/);
});
