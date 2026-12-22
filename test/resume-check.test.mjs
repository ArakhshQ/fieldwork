// The free résumé check: a real review for visitors, with the locked part never sent in the clear,
// limits that protect the AI budget, and Pro opening the rest without a second AI call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server.mjs';
import { createAi, MODELS } from '../lib/ai.mjs';
import { createSeal, freeView, OPEN_FIXES } from '../lib/resume-check.mjs';

const RESUME = 'Maya Chen, maya@example.edu. EXPERIENCE: Helped customers at a coffee shop. Ran the robotics club video every week. Worked on a bridge project with four classmates. Good with Excel and email.';
const REVIEW = {
  score: 64,
  headline: 'Good experience, quiet wording.',
  strengths: ['Clear dates'],
  fixes: [1, 2, 3, 4].map((n) => ({ original: `Line ${n}`, suggestion: `SECRET REWRITE ${n}`, why: `Reason ${n}` })),
  missing: ['A project link', 'SECRET MISSING'],
  tailoring: ['SECRET TAILORING'],
};

async function site(t, { env = {}, fail = false, clock } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    if (String(url).includes('api.anthropic.com')) {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (fail) return new Response('{}', { status: 529 });
      const text = body.model === MODELS.helper ? RESUME : JSON.stringify(REVIEW);
      return new Response(JSON.stringify({ content: [{ type: 'text', text }], usage: { input_tokens: 1000, output_tokens: 1000 } }), { headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('{}', { status: 404 });
  };
  const app = createApp({ env: { ANTHROPIC_API_KEY: 'k', PRO_PREVIEW_CODES: 'preview-code-123', ...env }, fetchImpl, ai: createAi({ apiKey: 'k', fetchImpl }), ...(clock ? { clock } : {}) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = async (path, body, headers = {}) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) };
  };
  return { base, post, calls };
}

test('a visitor gets the score and first fixes; the other rewrites are not in the answer', async (t) => {
  const { post, calls } = await site(t);
  const r = await post('/api/resume-check', { text: RESUME, target: 'marketing internship' });
  assert.equal(r.status, 200);
  assert.equal(r.json.check.score, 64);
  assert.equal(r.json.check.fixes.length, OPEN_FIXES);
  assert.equal(r.json.check.fixes[0].suggestion, 'SECRET REWRITE 1');
  assert.deepEqual(r.json.check.locked, [{ original: 'Line 3', why: 'Reason 3' }, { original: 'Line 4', why: 'Reason 4' }]);
  assert.equal(r.json.check.moreMissing, 1);
  assert.equal(r.json.check.tailoring, 1);
  for (const secret of ['SECRET REWRITE 3', 'SECRET REWRITE 4', 'SECRET MISSING', 'SECRET TAILORING']) assert.ok(!r.text.includes(secret), secret);
  assert.ok(!Buffer.from(r.json.sealed, 'base64url').toString('utf8').includes('SECRET'), 'sealed, not just encoded');
  assert.equal(calls[0].model, MODELS.fast);
  assert.ok(calls[0].messages[0].content.includes('marketing internship'));
  assert.ok(calls[0].system.includes('A rewritten line may say only what the document itself says'), 'the page promises we don’t change facts');
});

test('Pro opens the rest without another AI call; Free and strangers can’t, and a changed seal won’t open', async (t) => {
  const { post, calls } = await site(t);
  const { sealed } = (await post('/api/resume-check', { text: RESUME })).json;
  const before = calls.length;
  assert.equal((await post('/api/resume-check/open', { sealed })).status, 402);
  assert.equal((await post('/api/resume-check/open', { sealed }, { 'X-Pro-Code': 'wrong-code-000' })).status, 402);
  const ok = await post('/api/resume-check/open', { sealed }, { 'X-Pro-Code': 'preview-code-123' });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.review.fixes[3].suggestion, 'SECRET REWRITE 4');
  assert.equal(calls.length, before);
  const broken = `${sealed.slice(0, 40)}${sealed[40] === 'A' ? 'B' : 'A'}${sealed.slice(41)}`;
  assert.equal((await post('/api/resume-check/open', { sealed: broken }, { 'X-Pro-Code': 'preview-code-123' })).status, 410);
  assert.equal(createSeal('one').open(createSeal('two').close({ a: 1 })), null);
});

test('three checks a day for each address, a shared daily amount, and a failed check isn’t counted', async (t) => {
  let now = Date.parse('2026-12-22T12:00:00Z');
  const a = await site(t, { clock: () => now });
  const from = (ip) => ({ 'cf-connecting-ip': ip });
  for (let i = 0; i < 3; i++) assert.equal((await a.post('/api/resume-check', { text: RESUME }, from('1.1.1.1'))).status, 200);
  const fourth = await a.post('/api/resume-check', { text: RESUME }, from('1.1.1.1'));
  assert.equal(fourth.status, 429);
  assert.equal(fourth.json.code, 'check_limit');
  assert.equal((await a.post('/api/resume-check', { text: RESUME }, from('2.2.2.2'))).status, 200);
  now += 86400000;
  assert.equal((await a.post('/api/resume-check', { text: RESUME }, from('1.1.1.1'))).status, 200);

  const b = await site(t, { env: { FREE_CHECK_DAILY_USD: '0.055' } });
  assert.equal((await b.post('/api/resume-check', { text: RESUME }, from('1.1.1.1'))).status, 200);
  assert.equal((await b.post('/api/resume-check', { text: RESUME }, from('3.3.3.3'))).json.code, 'busy');

  const c = await site(t, { fail: true });
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/resume-check', { text: RESUME }, from('1.1.1.1'))).status, 503);
});

test('files: a PDF is read first, anything unreadable or too short is refused before any AI', async (t) => {
  const { post, calls } = await site(t);
  const pdf = await post('/api/resume-check', { file: Buffer.from('%PDF-1.7 x').toString('base64') });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.json.text, RESUME);
  assert.deepEqual(calls.map((c) => c.model), [MODELS.helper, MODELS.fast]);
  assert.equal((await post('/api/resume-check', { file: Buffer.from([1, 0, 2]).toString('base64') })).status, 422);
  assert.equal((await post('/api/resume-check', { text: 'hi' })).status, 400);
  assert.equal((await post('/api/resume-check', 'not json')).status, 400);
  assert.equal((await post('/api/resume-check', { text: RESUME }, { Origin: 'https://elsewhere.example' })).status, 403);
  assert.equal(calls.length, 2);
});

test('the page is public, in the sitemap, promises only what is true, and states the trial’s terms', async (t) => {
  const { base } = await site(t, { env: { SITE_URL: '' } });
  const html = await (await fetch(`${base}/resume-check`)).text();
  assert.match(html, /<h1>How good is your résumé, really\?<\/h1>/);
  assert.ok(html.includes('then $19.99 a month unless you cancel') && html.includes('<figcaption>Example</figcaption>'));
  assert.ok(!/style="/.test(html), 'no inline styles');
  assert.ok((await (await fetch(`${base}/sitemap.xml`)).text()).includes('/resume-check</loc>'));
  const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');
  const [result, pricing, pro, privacy] = await Promise.all(['public/js/resume-result.js', 'public/pricing.html', 'public/js/pro.js', 'public/privacy.html'].map(read));
  assert.ok(result.includes('$0 today. $19.99 a month from') && result.includes('Card needed.'));
  assert.ok(pro.includes('Then $19.99 a month unless you cancel first. Card needed.'));
  assert.ok(pricing.includes('href="/#plans/trial"') && pricing.includes('150 AI credits') && !pricing.includes('21% less') && !pricing.includes('uses 90 credits'));
  assert.ok(privacy.includes('id="resume-check"'));
  assert.equal(freeView({ score: 1, headline: '', strengths: [], fixes: [], missing: [] }).moreMissing, 0);
});
