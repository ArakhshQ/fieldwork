import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createApp, securityHeaders } from '../server.mjs';
import { createAi } from '../lib/ai.mjs';
import { createPro, CREDITS, CREDIT_COST } from '../lib/pro.mjs';
import { speakable, speechCost, speechSettings, DEFAULT_VOICE, BACKUP_VOICE, SPEECH_URL } from '../lib/speech.mjs';
import { coachRequest } from '../lib/tools.mjs';
import { pickVoice } from '../public/js/browser-voice.js';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const AUDIO = Buffer.alloc(2000, 7);
const USER = '33333333-3333-3333-3333-333333333333';

test('spoken text is plain words, cut at a sentence end', () => {
  assert.equal(speakable('**Start** with [the NIH program](https://x.org). Then email - one lab 🎓', 200), 'Start with the NIH program. Then email - one lab');
  assert.equal(speakable('- First step\n- Second step', 200), 'First step Second step');
  const long = 'One short sentence here. '.repeat(40);
  const cut = speakable(long, 100);
  assert.ok(cut.length <= 100 && cut.endsWith('.'));
});

test('the voice and models can be set in Render, and odd values are ignored', () => {
  assert.deepEqual(speechSettings({ ELEVENLABS_API_KEY: ' k ' }), { key: 'k', voice: DEFAULT_VOICE, freeModel: 'eleven_flash_v2_5', proModel: 'eleven_multilingual_v2' });
  assert.equal(speechSettings({ ELEVENLABS_VOICE_ID: 'abc/../x' }).voice, DEFAULT_VOICE);
  assert.equal(speechSettings({ ELEVENLABS_VOICE_ID: 'JBFqnCBsd6RMkjVDRZzb' }).voice, 'JBFqnCBsd6RMkjVDRZzb');
  assert.equal(speechCost('eleven_flash_v2_5', 1000), 0.04);
  assert.equal(speechCost('eleven_multilingual_v2', 500), 0.04);
});

test('audio from the speech route is allowed to play, nothing else is opened', () => {
  const csp = securityHeaders({})['Content-Security-Policy'];
  assert.match(csp, /media-src 'self' blob: data:/);
  assert.doesNotMatch(csp, /elevenlabs/, 'the browser never talks to ElevenLabs directly');
});

test('every credit price in the code is in the newest SQL file', () => {
  const latest = readdirSync(new URL('../supabase/', import.meta.url))
    .filter((f) => /^\d{3}_.*\.sql$/.test(f))
    .sort()
    .reverse()
    .map((f) => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8'))
    .find((sql) => sql.includes('function public.ai_credit_cost'));
  for (const [action, cost] of Object.entries(CREDIT_COST)) assert.match(latest, new RegExp(`when '${action}' then ${cost}\\b`), action);
});

test('a spoken coach reply asks for a short, plain answer', () => {
  const messages = [{ role: 'user', content: 'how do I find a lab' }];
  const spoken = coachRequest({ messages, voice: true });
  assert.match(spoken.system, /read aloud/);
  assert.equal(spoken.maxTokens, 1200);
  assert.doesNotMatch(coachRequest({ messages }).system, /read aloud/);
});

function speechServer(t, { env = {}, failSpeech = false, refuse = () => null } = {}) {
  const spoken = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/auth/v1/user')) return init.headers.Authorization === 'Bearer free' ? json({ id: USER, email: 'sam@uni.edu' }) : json({}, 401);
    if (u.includes('/rest/v1/subscriptions')) return json([]);
    if (u.includes('/rest/v1/rpc/join_my_school')) return json(null);
    if (u.startsWith(SPEECH_URL)) {
      spoken.push({ url: u, key: init.headers['xi-api-key'], body: JSON.parse(init.body) });
      if (failSpeech) return json({ detail: 'quota' }, 401);
      const no = refuse(u);
      if (no) return json({ detail: { status: no.status } }, no.http);
      return { ok: true, status: 200, arrayBuffer: async () => AUDIO.buffer.slice(AUDIO.byteOffset, AUDIO.byteOffset + AUDIO.length) };
    }
    throw new Error(u);
  };
  const ENV = { ANTHROPIC_API_KEY: 'k', ELEVENLABS_API_KEY: 'eleven-key', SUPABASE_URL: 'https://p.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', PRO_PREVIEW_CODES: 'preview-code-123', ...env };
  const app = createApp({ env: ENV, fetchImpl, pro: createPro({ env: ENV, fetchImpl }), ai: createAi({ apiKey: 'k', fetchImpl }) });
  return new Promise((r) => app.listen(0, '127.0.0.1', r)).then(() => {
    t.after(() => new Promise((r) => app.close(r)));
    const base = `http://127.0.0.1:${app.address().port}`;
    const post = (body, headers = { Authorization: 'Bearer free' }) =>
      fetch(base + '/api/voice/speak', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: JSON.stringify(body) });
    const credits = async () => (await fetch(base + '/api/pro/status', { headers: { 'X-Pro-Code': 'preview-code-123' } }).then((r) => r.json())).remaining.credits;
    const config = () => fetch(base + '/api/config').then((r) => r.json());
    return { post, spoken, credits, config };
  });
}

test('speech: guests sign in; free accounts get a few short lines in the fast voice', async (t) => {
  const { post, spoken, config } = await speechServer(t);
  assert.equal((await config()).naturalVoice, true);
  assert.equal((await post({ text: 'Hi there!' }, {})).status, 401);
  const res = await post({ text: 'Hi Sam! What internship are you looking for today?' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.equal(Buffer.from(await res.arrayBuffer()).length, AUDIO.length);
  assert.equal(spoken[0].key, 'eleven-key');
  assert.equal(spoken[0].body.model_id, 'eleven_flash_v2_5');
  assert.ok(spoken[0].url.startsWith(`${SPEECH_URL}${DEFAULT_VOICE}?`));
  assert.equal((await post({ text: 'x'.repeat(50), purpose: 'coach' })).status, 402, 'the spoken coach is Pro');
  // The same line again comes from memory: no second call to ElevenLabs.
  await post({ text: 'Hi Sam! What internship are you looking for today?' });
  assert.equal(spoken.length, 1);
  let last;
  for (let i = 0; i < 6; i++) last = await post({ text: `Which city, number ${i}?` });
  assert.equal(last.status, 429, 'free accounts get a handful of lines a day');
  assert.ok(spoken.every((s) => s.body.text.length <= 200));
});

test('speech: Pro gets the better voice; a spoken coach reply costs credits, refunded if it fails', async (t) => {
  const { post, spoken, credits } = await speechServer(t);
  const pro = { 'X-Pro-Code': 'preview-code-123' };
  assert.equal((await post({ text: 'Got it. Searching biotech in Boston.' }, pro)).status, 200);
  assert.equal(spoken[0].body.model_id, 'eleven_multilingual_v2');
  assert.equal(await credits(), CREDITS.preview, 'short lines cost no credits');
  const reply = 'Start with two labs whose recent papers you enjoyed. '.repeat(20);
  assert.equal((await post({ text: reply, purpose: 'coach' }, pro)).status, 200);
  assert.ok(spoken[1].body.text.length <= 600);
  assert.equal(await credits(), CREDITS.preview - CREDIT_COST.speech);

  const broken = await speechServer(t, { failSpeech: true });
  const res = await broken.post({ text: reply, purpose: 'coach' }, pro);
  assert.equal(res.status, 502);
  assert.equal((await res.json()).code, 'speech_failed');
  assert.equal(await broken.credits(), CREDITS.preview, 'credits come back when the voice fails');
});

test('speech: without an ElevenLabs key the page uses the browser’s voice', async (t) => {
  const { post, spoken, config } = await speechServer(t, { env: { ELEVENLABS_API_KEY: '' } });
  assert.equal((await config()).naturalVoice, false);
  const res = await post({ text: 'Hi there!' });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, 'speech_off');
  assert.equal(spoken.length, 0);
});

test('speech: when the account can’t use the main voice, the other male voice answers, and it isn’t asked twice', async (t) => {
  for (const no of [{ http: 402, status: 'paid_plan_required' }, { http: 404, status: 'voice_not_found' }, { http: 400, status: 'voice_not_fine_tuned' }]) {
    const { post, spoken } = await speechServer(t, { refuse: (u) => (u.includes(DEFAULT_VOICE) ? no : null) });
    assert.equal((await post({ text: 'Hi Sam! Where should I look?' })).status, 200);
    assert.equal((await post({ text: 'Which city?' })).status, 200);
    const used = spoken.map((s) => (s.url.includes(DEFAULT_VOICE) ? 'main' : s.url.includes(BACKUP_VOICE) ? 'backup' : '?'));
    assert.deepEqual(used, ['main', 'backup', 'backup'], no.status);
  }
  // A bad key or an empty quota isn't the voice's fault: no second call.
  const broke = await speechServer(t, { refuse: () => ({ http: 401, status: 'quota_exceeded' }) });
  assert.equal((await broke.post({ text: 'Hi Sam!' })).status, 502);
  assert.equal(broke.spoken.length, 1);
});

test('the browser’s own voice is a man’s too, wherever there is one', () => {
  const v = (name, lang = 'en-US') => ({ name, lang });
  const pick = (...list) => pickVoice(list)?.name;
  assert.equal(pick(v('Microsoft Aria Online (Natural)'), v('Microsoft Guy Online (Natural)'), v('Microsoft Andrew Online (Natural)')), 'Microsoft Andrew Online (Natural)');
  assert.equal(pick(v('Google US English'), v('Google UK English Female', 'en-GB'), v('Google UK English Male', 'en-GB')), 'Google UK English Male');
  assert.equal(pick(v('Microsoft Zira'), v('Microsoft David')), 'Microsoft David');
  assert.equal(pick(v('Daniel', 'fr-FR'), v('Samantha', 'en_US')), 'Samantha', 'English first');
  assert.equal(pickVoice([]), null);
});

test('voice mode waits through pauses, and longer when a sentence sounds unfinished', async () => {
  const src = readFileSync(new URL('../public/js/voice.js', import.meta.url), 'utf8');
  assert.match(src, /r\.continuous = true;/, 'the microphone stays open through pauses');
  const pause = Number(/export const PAUSE_MS = (\d+);/.exec(src)[1]);
  const longer = Number(/export const UNFINISHED_MS = (\d+);/.exec(src)[1]);
  assert.ok(pause >= 2000 && longer > pause);
  const UNFINISHED = new Function(`return ${/const UNFINISHED = (\/.+\/i);/.exec(src)[1]}`)();
  for (const s of ['paid marketing internships near', 'research in biology and', 'I want something, um', 'labs at Boston University working on,'])
    assert.ok(UNFINISHED.test(s), s);
  for (const s of ['paid marketing internships near Austin', 'research in biology this summer', 'something in data science'])
    assert.ok(!UNFINISHED.test(s), s);
});

test('the voice sounds relaxed and a little excited, not flat', async () => {
  const { DELIVERY } = await import('../lib/speech.mjs');
  assert.ok(DELIVERY.stability < 0.5 && DELIVERY.style > 0.3 && DELIVERY.speed >= 1);
  assert.match(coachRequest({ messages: [{ role: 'user', content: 'hi' }], voice: true }).system, /excited for them/);
});
