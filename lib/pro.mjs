// Who may use paid AI features, and how much.
//
// Two ways in:
//  1. Preview codes (PRO_PREVIEW_CODES, comma-separated) for the owner and
//     testers before accounts and billing are live. Usage is counted in memory.
//  2. A signed-in student with an active Stripe subscription, a place in the pilot (lib/pilot.mjs), a school plan, or a free trial on Stripe (025). The server checks
//     the Supabase session, reads the subscription with the student's own
//     token (row-level security), and spends monthly AI credits with a database
//     function the student cannot reset.
// A daily AI budget (AI_DAILY_BUDGET_USD) caps total spend no matter what.
import { createHash, timingSafeEqual } from 'node:crypto';
import { WEEK } from './stripe.mjs';

// Pro is a monthly allowance of AI credits. Each tool spends credits in line with
// what it costs us (one credit is roughly one cent of AI), so no student can cost
// more than their allowance, whatever mix of tools they use.
// Keep in sync with public.ai_credit_cost (latest: supabase/015_connect.sql).
export const CREDIT_COST = {
  scout: 36, // Local Scout: four short searches, then every page is read and checked (was 90 until 13 Dec 2026)
  scout_city: 18, // each extra city in the same Local Scout search: 3 more searches, 6 more postings checked
  application: 25,
  connect: 25, // Connect: finds real researchers in public records, ranks them with Opus, finds their pages
  form: 30, // reads an application form (exact for Greenhouse) and drafts every answer and a cover letter
  review: 20,
  briefing: 15,
  email: 10,
  interview: 5,
  letter: 5,
  chat: 2,
  import: 1,
  voice: 1, // understanding one spoken search (the speech-to-text itself runs in the browser)
  speech: 6, // one spoken coach reply in the natural voice (ElevenLabs, up to 600 characters)
};
export const CREDITS = { pro: 1000, diamond: 2500, preview: 500 };
// The database functions that spend and return each kind of plan's credits.
const PLANS = {
  subscriber: { consume: 'consume_ai_credits', refund: 'refund_ai_credits' },
  pilot: { consume: 'consume_pilot_credits', refund: 'refund_pilot_credits' },
  school: { consume: 'consume_school_credits', refund: 'refund_school_credits' },
  trial: { consume: 'consume_trial_credits', refund: 'refund_trial_credits' },
};
const capOf = (who) =>
  who.pass ? WEEK.credits : who.kind === 'school' ? who.school.studentCredits : who.kind === 'pilot' ? who.pilot.cap : who.kind === 'trial' ? TRIAL.credits : who.tier === 'diamond' ? CREDITS.diamond : CREDITS.pro;
// The free trial (supabase/025_trial.sql): a Stripe subscription that starts with 3 free days, card on file.
// While Stripe says "trialing" it has its own 150 credits (about $1.50 of AI), counted apart from paid months.
export const TRIAL = { days: 3, credits: 150 };

const sha = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 16);
const same = (a, b) => {
  const x = Buffer.from(a || ''),
    y = Buffer.from(b || '');
  return x.length === y.length && timingSafeEqual(x, y);
};
const month = (now) => new Date(now).toISOString().slice(0, 7);

export function createPro({ env = {}, fetchImpl = fetch, now = () => Date.now() } = {}) {
  const codes = String(env.PRO_PREVIEW_CODES || '')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c.length >= 8);
  const supabaseUrl = env.SUPABASE_URL ? String(env.SUPABASE_URL).replace(/\/+$/, '') : '';
  const supabaseKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || '';
  const budget = Number(env.AI_DAILY_BUDGET_USD) || 25;
  const counts = new Map();
  let spendDay = '';
  let spent = 0;

  async function supabase(path, token, init = {}) {
    const res = await fetchImpl(`${supabaseUrl}${path}`, {
      ...init,
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Supabase ${res.status}`);
    return res.status === 204 ? null : res.json();
  }

  /** The signed-in Supabase user behind a request's Bearer token, or null. */
  async function user(req) {
    const auth = String(req.headers.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token || !supabaseUrl || !supabaseKey) return null;
    try {
      const u = await supabase('/auth/v1/user', token);
      return u?.id ? { id: u.id, email: u.email || '' } : null;
    } catch {
      return null;
    }
  }

  /** @returns {Promise<null | {kind, id, plan, token?}>} */
  async function identify(req) {
    const code = String(req.headers['x-pro-code'] || '').trim();
    if (code && codes.some((c) => same(c, code))) return { kind: 'preview', id: `code:${sha(code)}`, plan: 'preview' };
    const auth = String(req.headers.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token || !supabaseUrl || !supabaseKey) return null;
    try {
      const user = await supabase('/auth/v1/user', token);
      if (!user?.id) return null;
      const [rows, pilots] = await Promise.all([
        supabase(`/rest/v1/subscriptions?select=status,plan,current_period_end,cancel_at_period_end&user_id=eq.${encodeURIComponent(user.id)}`, token),
        // Empty before supabase/018_pilot.sql is run.
        supabase(`/rest/v1/pilot_members?select=used,allowance,bonus,ends_at,asked_at,feedback_at,rated&user_id=eq.${encodeURIComponent(user.id)}`, token).catch(() => []),
      ]);
      const active = (rows || []).filter(
        (r) =>
          ['active', 'trialing', 'past_due'].includes(r.status) &&
          (!r.current_period_end || new Date(r.current_period_end).valueOf() > now()),
      );
      // Diamond is Pro with more of everything: `plan` stays 'pro' so every Pro check holds; `tier` says which.
      // A free trial on Stripe: Pro, but with the trial's own credits until the first payment.
      const paid = active.filter((r) => r.status !== 'trialing');
      if (active.length && !paid.length) {
        const ends = active.map((r) => r.current_period_end).filter(Boolean).sort()[0] || null;
        return { kind: 'trial', id: user.id, plan: 'pro', tier: 'pro', token, trial: { cap: TRIAL.credits, endsAt: ends, days: TRIAL.days, cancelled: active.every((r) => r.cancel_at_period_end) } };
      }
      // A week pass (lib/stripe.mjs WEEK) has its own smaller allowance; a plan bought next to it wins.
      if (paid.length && paid.every((r) => r.plan === 'week')) {
        const ends = paid.map((r) => r.current_period_end).filter(Boolean).sort().pop() || null;
        return { kind: 'subscriber', id: user.id, plan: 'pro', tier: 'pro', token, pass: { endsAt: ends, credits: WEEK.credits, scouts: WEEK.scouts } };
      }
      if (active.length) return { kind: 'subscriber', id: user.id, plan: 'pro', tier: active.some((r) => r.plan === 'diamond') ? 'diamond' : 'pro', token };
      // The student pilot: its own credits until it ends. Once the last ones are spent (the cheapest
      // tool needs 2), the student is on Free again, with the free Local Scout searches.
      const p = Array.isArray(pilots) ? pilots[0] : null;
      if (p && new Date(p.ends_at).valueOf() > now() && !(p.feedback_at && p.allowance - p.used < 2))
        return {
          kind: 'pilot',
          id: user.id,
          email: user.email || '',
          plan: 'pro',
          token,
          pilot: { credits: Math.max(0, p.allowance - p.used), cap: p.allowance, bonus: p.bonus, endsAt: p.ends_at, asked: !!p.asked_at, feedback: !!p.feedback_at, rated: p.rated || [] },
        };
      // A school plan: joins the student's school by email domain on first use.
      const school = await supabase('/rest/v1/rpc/join_my_school', token, { method: 'POST', body: '{}' }).catch(() => null);
      if (school?.active && school.role)
        return {
          kind: 'school',
          id: user.id,
          plan: 'pro',
          token,
          school: { id: school.id, name: school.name, role: school.role, endsOn: school.endsOn, studentCredits: school.studentCredits },
        };
      return { kind: 'free', id: user.id, plan: 'free', hadPlan: (rows || []).length > 0, ...(school?.name ? { school: { name: school.name, full: !!school.full, active: !!school.active } } : {}) };
    } catch {
      return null;
    }
  }

  /** Reserve one use of an action. Returns {ok, remaining} or {ok:false, reason}. */
  async function consume(who, action) {
    const day = new Date(now()).toISOString().slice(0, 10);
    if (day !== spendDay) {
      spendDay = day;
      spent = 0;
    }
    if (spent >= budget) return { ok: false, reason: 'budget' };
    const price = CREDIT_COST[action];
    if (!price) return { ok: false, reason: 'limit', cap: 0 };
    if (who.kind === 'preview') {
      const key = `${who.id}:${month(now())}`;
      const used = counts.get(key) || 0;
      if (used + price > CREDITS.preview) return { ok: false, reason: 'limit', cap: CREDITS.preview };
      counts.set(key, used + price);
      return { ok: true, remaining: CREDITS.preview - used - price };
    }
    if (PLANS[who.kind]) {
      const fn = PLANS[who.kind].consume;
      const cap = capOf(who);
      // The week pass spends from the same monthly counter, so its smaller allowance is checked here first.
      if (who.pass) {
        const left = await remaining(who).catch(() => null);
        if (!left) return { ok: false, reason: 'unavailable' };
        if (left.credits < price) return { ok: false, reason: 'limit', cap };
      }
      try {
        const r = await supabase(`/rest/v1/rpc/${fn}`, who.token, {
          method: 'POST',
          body: JSON.stringify({ p_action: action }),
        });
        const row = Array.isArray(r) ? r[0] : r;
        return row?.allowed ? { ok: true, remaining: row.remaining } : { ok: false, reason: who.kind === 'school' ? 'school_limit' : 'limit', cap };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    }
    return { ok: false, reason: 'not_pro' };
  }

  /** Give back the credits for a use that failed before producing anything. */
  async function refund(who, action) {
    const price = CREDIT_COST[action] || 0;
    if (!price || !who) return;
    if (who.kind === 'preview') {
      const key = `${who.id}:${month(now())}`;
      counts.set(key, Math.max(0, (counts.get(key) || 0) - price));
      return;
    }
    if (PLANS[who.kind] && env.SUPABASE_SECRET_KEY) {
      await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${PLANS[who.kind].refund}`, {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_SECRET_KEY,
          Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_user: who.id, p_action: action }),
        signal: AbortSignal.timeout(10000),
      }).catch(() => {});
    }
  }

  /** Count what a call cost toward today's budget and, for an account, per student and tool (017). */
  function record(cost, who, tool) {
    const usd = Number(cost) || 0;
    spent += usd;
    if (!usd || !tool || !who || who.kind === 'preview' || !supabaseUrl || !env.SUPABASE_SECRET_KEY) return;
    fetchImpl(`${supabaseUrl}/rest/v1/rpc/log_ai_cost`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user: who.id, p_tool: tool, p_usd: usd }),
      signal: AbortSignal.timeout(10000),
    }).catch(() => {});
  }

  /** Credits left this month (pilot: in all): { credits, cap }. */
  async function remaining(who) {
    if (who?.kind === 'pilot') return { credits: who.pilot.credits, cap: who.pilot.cap };
    if (who?.kind === 'preview') {
      return { credits: CREDITS.preview - (counts.get(`${who.id}:${month(now())}`) || 0), cap: CREDITS.preview };
    }
    if (who?.kind === 'subscriber' || who?.kind === 'school' || who?.kind === 'trial') {
      const cap = capOf(who);
      try {
        // Trial credits are counted under month 'trial', so they never touch a paid month's 1,000.
        const rows = await supabase(`/rest/v1/ai_usage?select=action,count&month=eq.${who.kind === 'trial' ? 'trial' : month(now())}&action=eq.credits`, who.token);
        return { credits: Math.max(0, cap - (rows?.[0]?.count || 0)), cap };
      } catch {
        return null;
      }
    }
    return null;
  }

  /** Dollars of AI left in today's budget, for free features that spend from it too. */
  function budgetLeft() {
    const day = new Date(now()).toISOString().slice(0, 10);
    if (day !== spendDay) {
      spendDay = day;
      spent = 0;
    }
    return budget - spent;
  }

  return { identify, user, consume, refund, record, remaining, budgetLeft, previewEnabled: codes.length > 0, spentToday: () => spent };
}
