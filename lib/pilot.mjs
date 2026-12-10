// The student pilot: invited students get Pro tools free (their own credits, once) and more credits
// when they send the feedback form. The owner makes pilots on /admin; the data is in supabase/018.
//
// GET  /api/pilot/open                                      the pilot on the site: { open, left, credits, bonus, days }
// POST /api/pilot/join      { code } or { open: true }      join with the code from the link, or the pilot on the site
// POST /api/pilot/quick     { tool, useful, note }          "Was this useful?" after a result
// POST /api/pilot/feedback  { missing, best, problem, price, contact }   the form; adds the bonus credits
//
// After a student has used more than three different AI tools (or half their credits), Internium asks
// for feedback in the app and, if the owner switched it on for that pilot, with one email.
import { sendMail } from './mailer.mjs';

/** Which AI tool a request belongs to, in the words the admin page shows. */
const TOOL = {
  scout: 'Local Scout',
  'local-email': 'Local Scout',
  connect: 'Connect',
  'connect-email': 'Connect',
  briefing: 'Professor emails',
  email: 'Professor emails',
  application: 'Applications',
  form: 'Applications',
  'apply-email': 'Applications',
  review: 'Résumé and essay review',
  'interview/start': 'Interview practice',
  'interview/answer': 'Interview practice',
  letter: 'Letter requests',
  coach: 'Coach',
  'draft-coach': 'Coach',
};
export const toolFor = (pathname) => TOOL[pathname.replace('/api/pro/', '')] || '';

export const MISSING = ['very', 'somewhat', 'not'];
export const PRICES = ['none', 'to10', '11to19', '20to25', 'over25'];
const JOIN_ERRORS = {
  code: 'That invite code isn’t right. Check the link you were sent.',
  full: 'This pilot is full. You can still use Internium’s free tools.',
  closed: 'This pilot isn’t taking new students anymore. You can still use Internium’s free tools.',
  paid: 'You already have Pro, so you don’t need the pilot.',
};
const OPEN_TTL = 30 * 1000;

export const pilotSender = (env = {}) => (/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(env.PILOT_MAIL_FROM || '') ? env.PILOT_MAIL_FROM : 'info@internium.app');

/** The one email that asks for feedback. The admin page shows this exact text. */
export function feedbackEmail({ to, bonus, total, site }) {
  const n = (x) => Number(x).toLocaleString('en-US');
  return {
    to,
    subject: 'How is Internium working for you?',
    heading: 'How is Internium working for you?',
    paragraphs: [
      'Thanks for being one of the first students to try Internium. You’ve used its AI tools enough to know what works and what doesn’t, and we’d like to hear it.',
      'It’s 5 short questions and takes about 2 minutes. We read every answer.',
      ...(bonus > 0 ? [`As a thank-you, you get ${n(bonus)} more AI credits as soon as you send it${total === 1000 ? ', for 1,000 in total: the same as a month of Pro' : ''}.`] : []),
    ],
    button: { label: bonus > 0 ? `Give feedback and get ${n(bonus)} credits` : 'Give feedback', url: `${site}/#feedback` },
    footer: 'You’re getting this one email because you joined the Internium pilot. You can also just reply to it.',
  };
}

export function createPilot({ env = {}, fetchImpl = fetch, clock = Date.now } = {}) {
  const url = env.SUPABASE_URL ? String(env.SUPABASE_URL).replace(/\/+$/, '') : '';
  const key = env.SUPABASE_SECRET_KEY || '';
  const site = /^https:\/\/[^\s/]+/.exec(env.SITE_URL || '')?.[0] || 'https://internium.app';
  const tries = new Map(); // user -> wrong codes today
  let day = '';
  let spots = null; // the pilot on the site, as last read: { at, value }

  async function rpc(name, body) {
    if (!url || !key) throw new Error('not set up');
    const res = await fetchImpl(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Supabase ${res.status} on ${name}`);
    return res.status === 204 ? null : res.json();
  }

  /** The pilot on the site, if it has room. Read at most every 30 seconds. Never throws. */
  async function open() {
    if (spots && clock() - spots.at < OPEN_TTL) return spots.value;
    let value = { open: false, left: 0 };
    try {
      const r = await rpc('pilot_open', {});
      const left = Math.max(0, Math.floor(Number(r?.left) || 0));
      if (left > 0) value = { open: true, left, credits: Number(r.credits) || 0, bonus: Number(r.bonus) || 0, days: Number(r.days) || 0 };
    } catch (e) {
      if (url && key) console.warn('Pilot:', e.message);
    }
    spots = { at: clock(), value };
    return value;
  }

  /** A pilot student just used an AI tool. Sends the feedback email when it's time. Never throws. */
  async function used(who, pathname) {
    const tool = toolFor(pathname);
    if (who?.kind !== 'pilot' || !tool) return;
    try {
      const r = await rpc('pilot_used', { p_user: who.id, p_feature: tool });
      if (!r?.email) return;
      const mail = await sendMail(env, { ...feedbackEmail({ to: who.email, bonus: r.bonus, total: r.total, site }), from: pilotSender(env), replyTo: pilotSender(env) }, fetchImpl);
      console.log(`Pilot feedback email ${mail.sent ? 'sent' : `not sent: ${mail.reason}`}`);
      if (!mail.sent) await rpc('pilot_email_failed', { p_user: who.id });
    } catch (e) {
      console.warn('Pilot:', e.message);
    }
  }

  async function handle(req, res, reqUrl, { send, pro, readBody }) {
    try {
      if (!req.headers.origin || new URL(req.headers.origin).host !== req.headers.host) return send(403, { error: 'Cross-origin requests are not allowed.' });
    } catch {
      return send(403, { error: 'Cross-origin requests are not allowed.' });
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, { error: 'Send JSON.' });
    let input;
    try {
      input = JSON.parse((await readBody(req, 16 * 1024)) || '{}') || {};
    } catch (e) {
      return send(e.status || 400, { error: e.status ? 'That’s too long to send.' : 'Send JSON.' });
    }
    const text = (k, n) => (typeof input[k] === 'string' ? input[k].replaceAll('\0', '').trim().slice(0, n) : '');
    const user = await pro.user(req);
    if (!user) return send(401, { error: 'Sign in first.', code: 'signin_required' });
    const today = new Date(clock()).toISOString().slice(0, 10);
    if (today !== day) (day = today), tries.clear();
    try {
      if (reqUrl.pathname === '/api/pilot/join') {
        const onSite = input.open === true;
        if (!onSite && (tries.get(user.id) || 0) >= 10) return send(429, { error: 'Too many tries today. Try again tomorrow.' });
        // Pro already on (a subscription or a school plan) would hide the pilot, and waste a place in it.
        const who = await pro.identify(req);
        if (who && ['subscriber', 'school'].includes(who.kind)) return send(409, { error: JOIN_ERRORS.paid, code: 'paid' });
        const r = onSite ? await rpc('join_open_pilot', { p_user: user.id }) : await rpc('join_pilot', { p_user: user.id, p_code: text('code', 40) });
        spots = null;
        if (r?.ok || r?.reason === 'already') return send(200, { ok: true, already: !r.ok });
        if (r?.reason === 'code') tries.set(user.id, (tries.get(user.id) || 0) + 1);
        return send(409, { error: JOIN_ERRORS[r?.reason] || JOIN_ERRORS.code, code: r?.reason || 'code' });
      }
      if (reqUrl.pathname === '/api/pilot/quick') {
        const tool = text('tool', 20);
        if (!['scout', 'connect'].includes(tool) || typeof input.useful !== 'boolean') return send(400, { error: 'Choose yes or no.' });
        return send(200, { ok: await rpc('pilot_quick', { p_user: user.id, p_tool: tool, p_answers: { useful: input.useful, note: text('note', 1000) } }) });
      }
      if (reqUrl.pathname === '/api/pilot/feedback') {
        const answers = { missing: text('missing', 10), best: text('best', 2000), problem: text('problem', 2000), price: text('price', 10), contact: input.contact === true };
        if (!MISSING.includes(answers.missing)) return send(400, { error: 'Pick an answer to the first question.' });
        if (answers.best.length < 10 || answers.problem.length < 10) return send(400, { error: 'Write at least a few words in both text boxes.' });
        if (answers.price && !PRICES.includes(answers.price)) return send(400, { error: 'Pick a price range.' });
        const r = await rpc('submit_pilot_feedback', { p_user: user.id, p_answers: answers });
        if (!r.ok) return send(409, { error: r.reason === 'already' ? 'You’ve already sent your feedback. Thank you!' : 'This form is for students in the pilot.', code: r.reason });
        return send(200, { ok: true, added: r.added });
      }
      return send(404, { error: 'Not found.' });
    } catch (e) {
      console.warn('Pilot:', e.message);
      return send(503, { error: 'That didn’t go through. Try again in a minute.' });
    }
  }

  return { handle, used, open };
}
