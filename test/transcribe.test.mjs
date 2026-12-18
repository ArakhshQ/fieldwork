// Speech-to-text on the server: the fallback when a browser's own speech recognition doesn't work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server.mjs';
import { createAi } from '../lib/ai.mjs';
import { createPro } from '../lib/pro.mjs';
import { STT_URL, MAX_BYTES, browserName } from '../lib/transcribe.mjs';
import { KEPT } from '../public/js/private-data.js';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const USER = '44444444-4444-4444-4444-444444444444';
const CLIP = Buffer.alloc(6000, 3);

function server(t, { env = {}, fail = false } = {}) {
  const sent = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer free' ? json({ id: USER, email: 'sam@uni.edu' }) : json({}, 401);
    if (u.includes('/rest/v1/subscriptions')) return json([]);
    if (u.includes('/rest/v1/rpc/join_my_school')) return json(null);
    if (u === STT_URL) {
      const file = init.body.get('file');
      sent.push({ key: init.headers['xi-api-key'], model: init.body.get('model_id'), lang: init.body.get('language_code'), size: file.size, type: file.type, name: file.name });
      return fail ? json({ detail: { status: 'quota_exceeded' } }, 401) : json({ text: '  paid biology research   this summer ' });
    }
    throw new Error(u);
  };
  const ENV = { ANTHROPIC_API_KEY: 'k', ELEVENLABS_API_KEY: 'eleven-key', SUPABASE_URL: 'https://p.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', ...env };
  const app = createApp({ env: ENV, fetchImpl, pro: createPro({ env: ENV, fetchImpl }), ai: createAi({ apiKey: 'k', fetchImpl }) });
  return new Promise((r) => app.listen(0, '127.0.0.1', r)).then(() => {
    t.after(() => new Promise((r) => app.close(r)));
    const base = `http://127.0.0.1:${app.address().port}`;
    const post = (body = CLIP, { type = 'audio/webm;codecs=opus', auth = 'Bearer free', origin = base } = {}) =>
      fetch(base + '/api/voice/transcribe', { method: 'POST', headers: { 'Content-Type': type, Origin: origin, ...(auth ? { Authorization: auth } : {}) }, body });
    const config = () => fetch(base + '/api/config').then((r) => r.json());
    const report = (body) => fetch(base + '/api/voice/report', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(body) });
    return { post, sent, config, report };
  });
}

test('transcribe: a signed-in student’s recording comes back as text; the clip goes to ElevenLabs once', async (t) => {
  const { post, sent, config } = await server(t);
  assert.equal((await config()).voiceTranscribe, true);
  const res = await post();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { text: 'paid biology research this summer' });
  assert.equal(sent.length, 1);
  assert.deepEqual({ ...sent[0] }, { key: 'eleven-key', model: 'scribe_v1', lang: 'en', size: CLIP.length, type: 'audio/webm', name: 'speech.webm' });
  // Safari records mp4.
  assert.equal((await post(CLIP, { type: 'audio/mp4' })).status, 200);
  assert.equal(sent[1].name, 'speech.m4a');
});

test('transcribe: guests, other sites, non-audio, empty and oversized clips are refused before ElevenLabs', async (t) => {
  const { post, sent } = await server(t);
  assert.equal((await post(CLIP, { auth: '' })).status, 401);
  assert.equal((await post(CLIP, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(CLIP, { type: 'application/json' })).status, 415);
  assert.equal((await post(Buffer.alloc(200))).status, 400, 'a click, not a sentence');
  assert.equal((await post(Buffer.alloc(MAX_BYTES + 10))).status, 413);
  assert.equal(sent.length, 0);
});

test('transcribe: free accounts get a few clips a day; a failure doesn’t count and says to type instead', async (t) => {
  const failing = await server(t, { fail: true });
  const bad = await failing.post();
  assert.equal(bad.status, 502);
  assert.match((await bad.json()).error, /type your search/);
  const { post } = await server(t);
  let last;
  for (let i = 0; i < 9; i++) last = await post();
  assert.equal(last.status, 429);
  assert.equal((await last.json()).code, 'transcribe_limit');
});

test('transcribe: without the ElevenLabs key the page isn’t told it can record', async (t) => {
  const { config, post } = await server(t, { env: { ELEVENLABS_API_KEY: '' } });
  assert.equal((await config()).voiceTranscribe, false);
  assert.equal((await post()).status, 503);
});

test('a failed voice try is logged with the reason and the browser, nothing else', async (t) => {
  const { report } = await server(t);
  const logs = [];
  const log = console.log;
  console.log = (m) => logs.push(String(m));
  try {
    assert.equal((await report({ code: 'network', engine: 'browser', step: 'switched', transcript: 'secret words' })).status, 200);
  } finally {
    console.log = log;
  }
  const line = logs.find((l) => l.startsWith('Voice problem'));
  assert.match(line, /network \(browser, switched\)/);
  assert.doesNotMatch(line, /secret/);
  assert.equal(browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0'), 'Firefox 132 on Windows');
  assert.equal(browserName('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 OPR/115.0'), 'Opera 115 on Windows');
  assert.equal(browserName('Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1'), 'Safari 16 on iOS');
});

test('the page switches to recording when the browser can’t hear, and remembers it on this device', () => {
  const js = readFileSync(new URL('../public/js/voice.js', import.meta.url), 'utf8');
  assert.match(js, /SWITCH = new Set\(\['network', 'service-not-allowed'/);
  assert.match(js, /\/api\/voice\/transcribe/);
  assert.match(js, /voiceAvailable = \(\) => !!voiceEngine\(\)/, 'Firefox gets voice through recording');
  assert.ok(KEPT.includes('fieldwork-voice-engine'));
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.welcome \.home-scout[^{]*\{[^}]*backdrop-filter: none/, 'no blur layer that Safari paints over the header');
});

test('phones get no see-through blur, and the words under the gold map sit above it', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 1024px\), \(hover: none\) \{\s*\*, \*::before, \*::after \{ -webkit-backdrop-filter: none !important; backdrop-filter: none !important; \}/, 'Safari misplaces blurred layers when zoomed');
  assert.match(css, /\.welcome \.home-scout \{ position: relative; z-index: 3; \}/);
});

test('the home map has fixed sizes on phones, and a phone reports where it really is', async (t) => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.welcome-art \.scan \{ display: block; position: relative; width: var\(--plate\); height: var\(--plate\);/, 'no aspect-ratio for Safari to get wrong');
  assert.match(css, /\.welcome-art \.scan-canvas \{ position: absolute; inset: 0;/);
  const js = readFileSync(new URL('../public/js/home.js', import.meta.url), 'utf8');
  assert.match(js, /\/api\/layout\/report/);
  const { report } = await server(t);
  const logs = [];
  const log = console.log;
  console.log = (m) => logs.push(String(m));
  try {
    const res = await fetch(new URL('/api/layout/report', (await report({})).url).href, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vw: 300, zoom: 1.25, overlap: true, rects: { canvas: [45, 485, 210, 210], cta: [10, 600, 100, 19] }, email: 'x@y.z' }) });
    assert.equal(res.status, 200);
  } finally {
    console.log = log;
  }
  const line = logs.find((l) => l.startsWith('Layout check'));
  assert.match(line, /vw=300 .*zoom=1\.25 .*overlap=YES .*canvas=45,485,210,210/);
  assert.doesNotMatch(line, /x@y/);
});
