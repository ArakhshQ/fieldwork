// The standalone pages (pricing, résumé check, about, the policies, schools, 404, contract): the CSP rules,
// the checkout links and their terms, the sealed résumé rewrites staying off the page, and the reading
// room's in-browser reader (which only reads, never sends).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deflateRawSync, deflateSync, crc32 } from 'node:zlib';
import { linesFromFile, linesFromText, readable } from '../public/js/resume-read.js';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');
const PAGES = ['pricing', 'resume-check', 'about', 'privacy', 'terms', 'subscriptions', 'schools', '404', 'contract'];

test('every standalone page keeps the CSP rules and loads the page styles after the design system', async () => {
  for (const name of PAGES) {
    const html = await read(`public/${name}.html`);
    assert.ok(!/\sstyle="/.test(html), `${name}: no inline styles`);
    assert.ok(!/<style[\s>]/.test(html), `${name}: no style blocks`);
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      const attrs = m[1];
      const body = m[2].trim();
      assert.ok(/\bsrc="\/js\//.test(attrs) || /type="application\/ld\+json"/.test(attrs), `${name}: scripts come from /js/ (or are data)`);
      if (/\bsrc=/.test(attrs)) assert.equal(body, '', `${name}: no inline code`);
    }
    assert.ok(!/https?:\/\/(?!internium\.app|schema\.org|www\.w3\.org)[^"'\s]+\.(js|css|woff2?)\b/.test(html), `${name}: nothing loaded from elsewhere`);
    const ds = html.indexOf('/ds.css');
    const pages = html.indexOf('/pages.css');
    assert.ok(ds > 0 && pages > ds, `${name}: pages.css after ds.css`);
  }
});

test('pricing reaches every checkout route and states each price with its terms', async () => {
  const html = await read('public/pricing.html');
  for (const route of ['/#plans/trial', '/#plans/week', '/#plans/monthly', '/#plans/season'])
    assert.ok(html.includes(`href="${route}"`), `links to ${route}`);
  assert.ok(html.includes('$0 today. Card needed. 150 AI credits. Then $19.99 a month unless you cancel.'));
  assert.ok(html.includes('One deadline? 7 days of Pro for $6.99.') && html.includes('One payment, no renewal.'));
  assert.ok(html.includes('Payments aren’t refunded'));
  assert.ok(html.includes('data-receipt') && html.includes('data-cycle-toggle'));
  // The trial block starts hidden (offer.js shows it), and the plain Pro button is there without scripts.
  assert.match(html, /class="pr-buy when-monthly trial-only" hidden/);
  assert.match(html, /class="button large block no-trial when-monthly" href="\/#plans\/monthly"/);
  // Prices search engines read match the page.
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(ld.offers.map((o) => o.price), ['19.99', '79', '6.99']);
});

test('the résumé result never puts a sealed rewrite on the page, and opens the offer sheet from a real link', async () => {
  const src = await read('public/js/resume-result.js');
  const sealed = src.slice(src.indexOf('function sealedItem'), src.indexOf('export function checkView'));
  assert.ok(sealed.length > 100 && !sealed.includes('suggestion'), 'sealed items only show the visitor’s own line');
  assert.match(src, /openOfferSheet\(\{ from: 'resume', prefer: 'week' \}\)/);
  assert.match(src, /go\.href = `\$\{base\}#plans\//, 'the button still works as a plain link');
  assert.ok(src.includes('$0 today. $19.99 a month from') && src.includes('Card needed.'));
  const page = await read('public/js/resume-check.js');
  assert.match(page, /moment\('result', \{ from: 'resume' \}\)/);
});

test('the policy pages keep their anchors and Google’s strings on the paper sheet', async () => {
  const privacy = await read('public/privacy.html');
  for (const id of ['google', 'resume-check', 'visits', 'photos', 'pilot']) assert.ok(privacy.includes(`id="${id}"`), id);
  assert.ok(privacy.includes('data-toc-source') && privacy.includes('data-toc'));
  const about = await read('public/about.html');
  assert.match(about, /<h1>Internium<\/h1>/);
  assert.doesNotMatch(about, />\s*(Sign in|Log in|Open Internium)\s*</);
});

test('the reading room reads pasted text, Word and PDF files in the browser, and drops unreadable ones', async () => {
  assert.deepEqual(linesFromText('Maya Chen\n\n  Boston,   MA \nx'), ['Maya Chen', 'Boston, MA']);
  assert.equal(readable(['\u0001\u0002 3 4 5 ##', '%%%% 1234 ^^^^ ~~~~ ????']), false);
  const lines = ['Maya Chen', 'maya.chen@example.edu', 'EDUCATION', 'Boston University, B.A. Neuroscience, expected 2027', 'EXPERIENCE', 'Research assistant, Memory and Sleep Lab', 'Ran participant sessions and cleaned data in Python.', 'SKILLS', 'Python, R, MATLAB and Excel.'];

  // A Word file: a deflated ZIP with word/document.xml.
  const xml = Buffer.from(`<w:document><w:body>${lines.map((l) => `<w:p><w:r><w:t>${l}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  const name = Buffer.from('word/document.xml');
  const comp = deflateRawSync(xml);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(comp.length, 18);
  local.writeUInt32LE(xml.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc32(xml), 16);
  central.writeUInt32LE(comp.length, 20);
  central.writeUInt32LE(xml.length, 24);
  central.writeUInt16LE(name.length, 28);
  const cd = Buffer.concat([central, name]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(30 + name.length + comp.length, 16);
  const docx = new File([Buffer.concat([local, name, comp, cd, end])], 'resume.docx');
  assert.deepEqual(await linesFromFile(docx), lines);

  // A PDF with its text in a compressed content stream.
  const content = deflateSync(Buffer.from(`BT /F1 11 Tf 72 740 Td 14 TL ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`, 'latin1'));
  const pdf = Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n4 0 obj\n<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`), content, Buffer.from('\nendstream\nendobj\n%%EOF\n')]);
  assert.deepEqual(await linesFromFile(new File([pdf], 'resume.pdf')), lines);

  // Anything else, or a file that can't be read, gives no lines (the reading room shows blank lines).
  assert.equal(await linesFromFile(new File([Buffer.from([1, 2, 3, 4])], 'resume.pdf')), null);
  assert.equal(await linesFromFile(new File(['hello'], 'photo.png')), null);
});
