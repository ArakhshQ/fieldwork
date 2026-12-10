// Natural speech for Internium's voice (ElevenLabs text-to-speech). The browser still turns the
// student's speech into text; this only gives Internium's own lines a natural voice.
//
// POST /api/voice/speak {text, purpose} → audio/mpeg
//  - purpose 'prompt': a short line from voice search or the coach's greeting (≤ 200 characters).
//    Free accounts: up to FREE_CLIPS a day on the fast model. Pro: up to PRO_CLIPS a day on the
//    better model. No credits: these lines are short and mostly cached.
//  - purpose 'coach': a spoken coach reply (Pro only, ≤ 600 characters), CREDIT_COST.speech each.
// Without ELEVENLABS_API_KEY the route answers 503 and the browser uses its own voice instead.
// Every clip counts toward AI_DAILY_BUDGET_USD like any other AI cost.

export const SPEECH_URL = 'https://api.elevenlabs.io/v1/text-to-speech/';
// One relaxed, young-sounding male voice everywhere, chosen by the owner from samples (10 Dec 2026):
// "Haven Sands", a Voice Library voice (paid plans only through the API). Library voices can be taken
// down by their maker after a notice period, so the backup is "Eddie - Natural and Helpful", one of
// ElevenLabs' Infinity voices, which don't expire. Change the voice with ELEVENLABS_VOICE_ID.
export const DEFAULT_VOICE = 'x8xv0H8Ako6Iw3cKXLoC';
export const BACKUP_VOICE = 'l7kNoIfnJKPg7779LI2t';
// Chill and a little excited (owner, 10 Dec 2026): lower stability lets the voice move with the words,
// style adds expression, and a touch faster than normal sounds keen rather than formal.
export const DELIVERY = { stability: 0.35, similarity_boost: 0.8, style: 0.45, use_speaker_boost: true, speed: 1.03 };
const RETRY_VOICE_MS = 60 * 60 * 1000;
// List prices per 1,000 characters (elevenlabs.io/pricing/api, December 2026).
const PRICE = { eleven_flash_v2_5: 0.04, eleven_turbo_v2_5: 0.04, eleven_multilingual_v2: 0.08, eleven_v3: 0.08 };
const LIMIT = { prompt: 200, coach: 600 };
const FREE_CLIPS = 6;
const PRO_CLIPS = 60;
const CACHE_SIZE = 150;

export function speechSettings(env = {}) {
  const key = String(env.ELEVENLABS_API_KEY || '').trim();
  const id = (v, fallback) => (/^[A-Za-z0-9_.-]{3,64}$/.test(String(v || '').trim()) ? String(v).trim() : fallback);
  return {
    key,
    voice: id(env.ELEVENLABS_VOICE_ID, DEFAULT_VOICE),
    freeModel: id(env.ELEVENLABS_MODEL_FREE, 'eleven_flash_v2_5'),
    proModel: id(env.ELEVENLABS_MODEL_PRO, 'eleven_multilingual_v2'),
  };
}

/** Plain words for speaking: no markdown, links or emoji, and cut at a sentence end within max. */
export function speakable(text, max) {
  let s = String(text || '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/[\p{Extended_Pictographic}️]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= max) return s;
  s = s.slice(0, max);
  const end = Math.max(s.lastIndexOf('. '), s.lastIndexOf('? '), s.lastIndexOf('! '));
  return end > max / 3 ? s.slice(0, end + 1) : s.replace(/\s+\S*$/, '') + '…';
}

export const speechCost = (model, chars) => ((PRICE[model] ?? 0.08) * chars) / 1000;

export function createSpeech({ env = {} } = {}) {
  const settings = speechSettings(env);
  const cache = new Map(); // model|voice|text → Buffer, most recent last
  const used = new Map(); // user id → clips today
  let day = '';
  let refusedUntil = 0; // this account can't use the main voice: go straight to the backup for a while

  async function synthesize(text, model, fetchImpl, now) {
    if (now >= refusedUntil) {
      try {
        return await synthesizeWith(settings.voice, text, model, fetchImpl);
      } catch (e) {
        if (!e.voiceRefused || settings.voice === BACKUP_VOICE) throw e;
        console.error(`Voice ${settings.voice} isn’t available to this ElevenLabs account (${e.message}). Trying the backup voice.`);
        refusedUntil = now + RETRY_VOICE_MS;
      }
    }
    return synthesizeWith(BACKUP_VOICE, text, model, fetchImpl);
  }

  async function synthesizeWith(voice, text, model, fetchImpl) {
    const key = `${model}|${voice}|${text}`;
    if (cache.has(key)) {
      const hit = cache.get(key);
      cache.delete(key);
      cache.set(key, hit);
      return { audio: hit, cost: 0, cached: true };
    }
    const res = await fetchImpl(`${SPEECH_URL}${encodeURIComponent(voice)}?output_format=mp3_44100_64`, {
      method: 'POST',
      headers: { 'xi-api-key': settings.key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: model, voice_settings: DELIVERY }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => null))?.detail;
      const reason = String(detail?.status || detail?.code || '').replace(/[^\w-]/g, '').slice(0, 60);
      // Refused because of the voice (not on this plan, or gone), not because of the key or the quota.
      const voiceRefused = [402, 403, 404].includes(res.status) || /voice/i.test(reason);
      throw Object.assign(new Error(`ElevenLabs ${res.status}${reason ? ` ${reason}` : ''}`), { voiceRefused });
    }
    const audio = Buffer.from(await res.arrayBuffer());
    if (audio.length < 100) throw new Error('ElevenLabs sent no audio');
    cache.set(key, audio);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    return { audio, cost: speechCost(model, text.length), cached: false };
  }

  async function handle(req, res, { send, pro, fetchImpl, clock = Date.now, readBody, headers = {} }) {
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return send(403, { error: 'Cross-origin requests are not allowed.' });
      } catch {
        return send(403, { error: 'Cross-origin requests are not allowed.' });
      }
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, { error: 'Send JSON.' });
    if (!settings.key) return send(503, { error: 'The natural voice isn’t switched on.', code: 'speech_off' });
    let input;
    try {
      input = JSON.parse(await readBody(req, 8192));
    } catch {
      return send(400, { error: 'Invalid JSON.' });
    }
    const purpose = input?.purpose === 'coach' ? 'coach' : 'prompt';
    const text = speakable(input?.text, LIMIT[purpose]);
    if (text.length < 2) return send(400, { error: 'Nothing to say.' });

    const who = await pro.identify(req);
    if (!who) return send(401, { error: 'Sign in to use voice.', code: 'signin_required' });
    const full = who.plan !== 'free';
    if (purpose === 'coach' && !full) return send(402, { error: 'The spoken coach is part of Pro.', code: 'pro_required' });
    if (pro.budgetLeft() <= 0) return send(503, { error: 'Voice is paused for today.', code: 'pro_paused' });

    const today = new Date(clock()).toISOString().slice(0, 10);
    if (today !== day) (day = today), used.clear();
    let charged = false;
    if (purpose === 'coach') {
      const quota = await pro.consume(who, 'speech');
      if (!quota.ok)
        return send(quota.reason === 'limit' || quota.reason === 'school_limit' ? 429 : 503, {
          error: quota.reason === 'limit' || quota.reason === 'school_limit' ? 'You’ve used your credits.' : 'Couldn’t check your Pro plan.',
          code: 'pro_limit',
        });
      charged = true;
    } else {
      const n = (used.get(who.id) || 0) + 1;
      if (n > (full ? PRO_CLIPS : FREE_CLIPS)) return send(429, { error: 'That’s enough spoken lines for today.', code: 'rate_limited' });
      used.set(who.id, n);
    }

    const model = full ? settings.proModel : settings.freeModel;
    try {
      const { audio, cost, cached } = await synthesize(text, model, fetchImpl, clock());
      pro.record(cost, who, purpose === 'coach' ? 'spoken-coach' : 'spoken-line');
      if (!cached) console.log(`Voice ${purpose} ${model} ${text.length} chars $${cost.toFixed(4)} (${who.kind})`);
      res.writeHead(200, { ...headers, 'Content-Type': 'audio/mpeg', 'Content-Length': audio.length, 'Cache-Control': 'no-store' });
      return res.end(audio);
    } catch (e) {
      console.error('Voice speech failed:', e.message);
      if (charged) await pro.refund(who, 'speech');
      return send(502, { error: 'The natural voice didn’t answer.', code: 'speech_failed' });
    }
  }

  return { handle, enabled: !!settings.key };
}
