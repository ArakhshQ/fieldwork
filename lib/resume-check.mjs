// The free résumé check (/resume-check, and AI Studio → Résumé review on Free): a real review, no
// account needed. A visitor sees the score, what works and the first fixes; the rest are written too,
// and Pro (or its free trial) opens them.
//
// Nothing about the résumé is kept here. The full review goes to the browser sealed (AES-256-GCM), and
// POST /api/resume-check/open unseals it for someone who has Pro, with no second AI call and no credits.
//
//   POST /api/resume-check        { text } or { file: base64 }, target? → { check, text, sealed }
//   POST /api/resume-check/open   { sealed } with a session            → { review }
//
// Limits: FREE_CHECKS_PER_DAY for each address (3) and FREE_CHECK_DAILY_USD for everyone together ($3).
// Every check also counts toward AI_DAILY_BUDGET_USD.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { AiError, MODELS } from './ai.mjs';
import { MAX_UPLOAD_BYTES, docxText, sniff } from './docs.mjs';
import { review, transcribePdf } from './tools.mjs';

export const OPEN_FIXES = 2; // shown in full for free
const RESERVE = 0.05; // set aside while a check runs; swapped for the real cost afterwards
const SEAL_DAYS = 30;

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const positive = (v, fallback) => (Number(v) > 0 ? Number(v) : fallback);

/** Seals and opens a review. Without a server secret the key lasts until the next restart. */
export function createSeal(secret) {
  const key = secret ? createHash('sha256').update(`internium resume check|${secret}`).digest() : randomBytes(32);
  return {
    close(value) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
    },
    open(text) {
      try {
        const b = Buffer.from(String(text || ''), 'base64url');
        const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 });
        d.setAuthTag(b.subarray(12, 28));
        return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
      } catch {
        return null;
      }
    },
  };
}

/** What a visitor without Pro sees. Locked fixes show their own line and the reason, never the rewrite. */
export function freeView(r) {
  const fixes = r.fixes || [];
  const missing = r.missing || [];
  return {
    score: r.score,
    headline: r.headline,
    strengths: r.strengths,
    fixes: fixes.slice(0, OPEN_FIXES),
    locked: fixes.slice(OPEN_FIXES).map((f) => ({ original: f.original, why: f.why })),
    missing: missing.slice(0, 1),
    moreMissing: Math.max(0, missing.length - 1),
    tailoring: (r.tailoring || []).length,
  };
}

function sameOrigin(req) {
  if (!req.headers.origin) return true;
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

export function createResumeCheck({ env = {}, clock = Date.now } = {}) {
  const perDay = Math.round(positive(env.FREE_CHECKS_PER_DAY, 3));
  const dailyUsd = positive(env.FREE_CHECK_DAILY_USD, 3);
  const seal = createSeal(env.SUPABASE_SECRET_KEY || env.STRIPE_SECRET_KEY || '');
  const used = new Map(); // address (hashed) -> checks today
  let day = '';
  let spent = 0;

  function today() {
    const d = new Date(clock()).toISOString().slice(0, 10);
    if (d !== day) (day = d), (spent = 0), used.clear();
  }

  async function open(req, res, { send, pro, input }) {
    const who = await pro.identify(req);
    if (!who || who.plan === 'free') return send(402, { error: 'The rest of your fixes are part of Pro.', code: 'pro_required' });
    const v = seal.open(str(input.sealed, 60000));
    if (!v?.review || !(clock() - v.at < SEAL_DAYS * 86400000)) return send(410, { error: 'That check is too old to open. Review your résumé again.', code: 'check_old' });
    return send(200, { review: v.review });
  }

  async function handle(req, res, url, { send, ai, pro, readBody }) {
    if (!sameOrigin(req)) return send(403, { error: 'Cross-origin requests are not allowed.' });
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, { error: 'Send JSON.' });
    let input;
    try {
      input = JSON.parse(await readBody(req, Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 4096));
    } catch (e) {
      return e.status === 413 ? send(413, { error: 'That file is over 4 MB.' }) : send(400, { error: 'Invalid JSON.' });
    }
    if (!input || typeof input !== 'object') return send(400, { error: 'Invalid JSON.' });
    if (url.pathname === '/api/resume-check/open') return open(req, res, { send, pro, input });
    if (url.pathname !== '/api/resume-check') return send(404, { error: 'Not found.' });
    if (!ai.enabled) return send(503, { error: 'The résumé check isn’t switched on yet.', code: 'ai_not_configured' });

    // Read what we can before using up a check.
    let text = str(input.text, 12000).trim();
    let pdf = '';
    if (!text && input.file) {
      const buf = Buffer.from(str(input.file, Math.ceil(MAX_UPLOAD_BYTES * 1.4)), 'base64');
      if (!buf.length || buf.length > MAX_UPLOAD_BYTES) return send(413, { error: 'Use a file up to 4 MB.' });
      const kind = sniff(buf);
      try {
        if (kind === 'pdf') pdf = buf.toString('base64');
        else if (kind === 'zip') text = docxText(buf).slice(0, 12000);
        else if (kind === 'text') text = buf.toString('utf8').slice(0, 12000).trim();
      } catch {
        /* falls through to the message below */
      }
      if (!pdf && !text) return send(422, { error: 'We couldn’t read that file. Use a PDF or Word (.docx) file, or paste the text.', code: 'unreadable' });
    }
    if (!pdf && text.length < 150) return send(400, { error: 'Add your whole résumé: paste the text or choose a file.', code: 'bad_request' });

    today();
    // Cloudflare (in front of Render) sets this address itself; it is only kept as a one-way code, for the day.
    const ip = String(req.headers['cf-connecting-ip'] || req.socket?.remoteAddress || '');
    const who = createHash('sha256').update(`${day}|${ip}`).digest('hex').slice(0, 16);
    const n = used.get(who) || 0;
    if (n >= perDay) return send(429, { error: 'That’s all the free checks for today. Come back tomorrow, or go Pro for a review of every version.', code: 'check_limit' });
    if (spent + RESERVE > dailyUsd || pro.budgetLeft() <= RESERVE) return send(429, { error: 'Free checks are full for today. They start again tomorrow.', code: 'busy' });
    used.set(who, n + 1);
    spent += RESERVE;
    let cost = 0;
    try {
      if (pdf) {
        const r = await transcribePdf(ai, pdf);
        cost += r.cost || 0;
        text = r.text;
      }
      const r = await review(ai, { kind: 'resume', text, target: str(input.target, 300), profile: {}, model: MODELS.fast, effort: 'low' });
      cost += r.cost || 0;
      return send(200, { check: freeView(r.result), text, sealed: seal.close({ at: clock(), review: r.result }) });
    } catch (e) {
      cost += e.cost || 0;
      used.set(who, Math.max(0, (used.get(who) || 1) - 1)); // a check that failed isn't used up
      if (e instanceof AiError) return send(e.status, { error: e.message, code: e.code });
      console.error('Résumé check failed:', e.message);
      return send(500, { error: 'The check didn’t finish. Try again.' });
    } finally {
      spent += cost - RESERVE;
      pro.record(cost);
      console.log(`AI résumé check $${cost.toFixed(4)} (free)`);
    }
  }

  return { handle, seal };
}
