// Speech-to-text on the server, for browsers whose own speech recognition doesn't work.
//
// Voice search normally uses the browser's speech recognition (public/js/voice.js). That fails in
// Firefox (it has none), in Chromium browsers that don't include Google's speech service (Brave,
// Opera, Vivaldi, Arc…: they report "network"), and on networks that block that service. Then the
// page records the student's sentence itself and sends the clip here; ElevenLabs' speech-to-text
// (the same account as the natural voice) turns it into text. The clip is not kept.
//
// POST /api/voice/transcribe   body: the recording (audio/webm, audio/mp4 or audio/ogg, ≤ 1.5 MB)
//   → { text }
// POST /api/voice/report {code, engine}  → 204. A failed voice try, for the server log only (the
//   reason and the browser's name, nothing about the person), so problems show up in the logs.
// Signed-in accounts only. Free accounts: FREE_CLIPS a day; Pro: PRO_CLIPS. Every clip counts
// toward AI_DAILY_BUDGET_USD.

export const STT_URL = 'https://api.elevenlabs.io/v1/speech-to-text';
// ElevenLabs Scribe: about $0.40 an hour of audio on API plans (elevenlabs.io/pricing/api). Used
// for the budget only; a sentence costs a fraction of a cent.
export const STT_PRICE_PER_MIN = 0.4 / 60;
export const MAX_BYTES = 1_500_000;
const FREE_CLIPS = 8;
const PRO_CLIPS = 80;
const TYPES = /^audio\/(webm|mp4|ogg|mpeg|wav|x-m4a|aac)(;.*)?$/i;

/** The raw bytes of a request, refusing anything over `limit`. */
export async function readRaw(req, limit) {
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('That recording is too long. Keep it under a minute.'), { status: 413 });
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts);
}

/** A short, coarse name for the browser ("Firefox 132", "Opera 115", "Chrome 131 on Windows"). */
export function browserName(ua = '') {
  const s = String(ua);
  const os = /Windows/.test(s) ? 'Windows' : /iPhone|iPad/.test(s) ? 'iOS' : /Mac OS X/.test(s) ? 'Mac' : /Android/.test(s) ? 'Android' : /Linux/.test(s) ? 'Linux' : 'other';
  const m =
    s.match(/(Firefox|FxiOS)\/(\d+)/) ||
    s.match(/(Edg|EdgA|EdgiOS)\/(\d+)/) ||
    s.match(/(OPR|Opera)\/(\d+)/) ||
    s.match(/(Vivaldi|YaBrowser|SamsungBrowser|DuckDuckGo)\/(\d+)/) ||
    s.match(/(CriOS|Chrome)\/(\d+)/) ||
    (/Safari\//.test(s) && s.match(/(Version)\/(\d+)/));
  const name = m ? { Edg: 'Edge', EdgA: 'Edge', EdgiOS: 'Edge', OPR: 'Opera', CriOS: 'Chrome', FxiOS: 'Firefox', Version: 'Safari' }[m[1]] || m[1] : 'unknown';
  return `${name}${m ? ` ${m[2]}` : ''} on ${os}`;
}

export function createTranscriber({ env = {} } = {}) {
  const key = String(env.ELEVENLABS_API_KEY || '').trim();
  const model = /^[A-Za-z0-9_.-]{3,40}$/.test(String(env.ELEVENLABS_STT_MODEL || '')) ? env.ELEVENLABS_STT_MODEL : 'scribe_v1';
  const used = new Map(); // user id → clips today
  let day = '';

  const sameOrigin = (req) => {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  };

  async function handle(req, res, { send, pro, fetchImpl, clock = Date.now }) {
    if (!sameOrigin(req)) return send(403, { error: 'Cross-origin requests are not allowed.' });
    const type = String(req.headers['content-type'] || '');
    if (!TYPES.test(type)) return send(415, { error: 'Send the recording as audio.' });
    if (!key) return send(503, { error: 'Voice input isn’t available in this browser yet. Type your search instead.', code: 'transcribe_off' });
    const who = await pro.identify(req);
    if (!who) return send(401, { error: 'Sign in to search by voice.', code: 'signin_required' });
    if (pro.budgetLeft() <= 0) return send(503, { error: 'Voice search is paused for today. Type your search instead.', code: 'pro_paused' });
    const today = new Date(clock()).toISOString().slice(0, 10);
    if (today !== day) (day = today), used.clear();
    const full = who.plan !== 'free';
    const n = used.get(who.id) || 0;
    if (n >= (full ? PRO_CLIPS : FREE_CLIPS)) return send(429, { error: 'That’s enough voice for today. Type your search instead.', code: 'transcribe_limit' });

    let audio;
    try {
      audio = await readRaw(req, MAX_BYTES);
    } catch (e) {
      return send(e.status || 400, { error: e.message });
    }
    if (audio.length < 1000) return send(400, { error: 'We didn’t catch that. Try again and speak a little longer.', code: 'empty' });
    used.set(who.id, n + 1);

    const ext = /mp4|m4a|aac/i.test(type) ? 'm4a' : /ogg/i.test(type) ? 'ogg' : /mpeg/i.test(type) ? 'mp3' : /wav/i.test(type) ? 'wav' : 'webm';
    const form = new FormData();
    form.append('model_id', model);
    form.append('language_code', 'en');
    form.append('tag_audio_events', 'false');
    form.append('file', new Blob([audio], { type: type.split(';')[0] }), `speech.${ext}`);
    try {
      const r = await fetchImpl(STT_URL, { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(30000) });
      if (!r.ok) {
        const detail = (await r.json().catch(() => null))?.detail;
        const reason = String(detail?.status || detail?.code || detail?.message || '').replace(/[^\w -]/g, '').slice(0, 80);
        throw new Error(`ElevenLabs speech-to-text ${r.status}${reason ? ` ${reason}` : ''}`);
      }
      const data = await r.json();
      const text = String(data?.text || '').replace(/\s+/g, ' ').trim().slice(0, 1500);
      // Roughly: opus at about 32 kb/s is 4 KB a second. Only for the budget.
      const minutes = Math.max(1 / 60, audio.length / 4000 / 60);
      pro.record(minutes * STT_PRICE_PER_MIN, who, 'voice-transcribe');
      console.log(`Voice transcribe ${text ? 'ok' : 'empty'} ${Math.round(audio.length / 1024)} KB (${who.kind})`);
      return send(200, { text });
    } catch (e) {
      used.set(who.id, n); // a failure doesn't count
      console.error(`Voice transcribe failed: ${e.message}`);
      return send(502, { error: 'We couldn’t hear that clearly. Try again, or type your search.', code: 'transcribe_failed' });
    }
  }

  /** A failed voice try, written to the log so it can be seen. */
  async function report(req, res, { send, readBody }) {
    if (!sameOrigin(req)) return send(403, { error: 'Cross-origin requests are not allowed.' });
    let input = {};
    try {
      input = JSON.parse(await readBody(req, 1024)) || {};
    } catch {
      /* nothing to read */
    }
    const code = String(input.code || 'unknown').replace(/[^\w-]/g, '').slice(0, 40);
    const engine = input.engine === 'server' ? 'server' : 'browser';
    const step = String(input.step || '').replace(/[^\w-]/g, '').slice(0, 30);
    console.log(`Voice problem: ${code} (${engine}${step ? `, ${step}` : ''}) in ${browserName(req.headers['user-agent'])}`);
    return send(200, { ok: true });
  }

  /** Where the home map and the words under it really are on a phone (numbers only, nothing about the person). */
  async function layout(req, res, { send, readBody }) {
    if (!sameOrigin(req)) return send(403, { error: 'Cross-origin requests are not allowed.' });
    let input = {};
    try {
      input = JSON.parse(await readBody(req, 2048)) || {};
    } catch {
      /* nothing to read */
    }
    const num = (v) => (Number.isFinite(+v) ? Math.round(+v * 100) / 100 : 0);
    const parts = [];
    for (const k of ['vw', 'vh', 'dpr', 'zoom', 'scrollY']) parts.push(`${k}=${num(input[k])}`);
    parts.push(`overlap=${input.overlap ? 'YES' : 'no'}`);
    const rects = input.rects && typeof input.rects === 'object' ? input.rects : {};
    for (const k of ['art', 'scan', 'canvas', 'mic', 'cta', 'say', 'alt']) if (Array.isArray(rects[k])) parts.push(`${k}=${rects[k].slice(0, 4).map(num).join(',')}`);
    console.log(`Layout check (home map) in ${browserName(req.headers['user-agent'])}: ${parts.join(' ')}`);
    return send(200, { ok: true });
  }

  return { handle, report, layout, enabled: !!key };
}
