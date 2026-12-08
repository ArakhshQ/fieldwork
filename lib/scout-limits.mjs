// How often Local Scout may run. It is the most expensive tool, so it has its own limits on top of
// credits:
//  - Free: FREE_SCOUTS_PER_MONTH searches a month for each student (4), and FREE_SCOUT_DAILY_USD a
//    day ($3) for all free searches together. Money a quiet day doesn't use carries over to busier
//    days in the same month.
//  - Pro and school plans: PRO_SCOUTS_PER_WEEK (3), starting again every Monday (UTC). An extra city
//    in the same search counts as half a search.
// A search that finds nothing or fails is given back, up to as many again as the limit.
//
// Counts live in the database (supabase/017_scout_limits.sql). Without it they're kept in memory.

const RESERVE = 0.25; // what one free search is expected to cost at most, set aside while it runs
const whole = (v, fallback) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : fallback);

export function createScoutLimits({ env = {}, fetchImpl = fetch, clock = Date.now } = {}) {
  const perMonth = whole(env.FREE_SCOUTS_PER_MONTH, 4);
  const perWeek = whole(env.PRO_SCOUTS_PER_WEEK, 3);
  const daily = Number(env.FREE_SCOUT_DAILY_USD) || 3;
  const url = env.SUPABASE_URL ? String(env.SUPABASE_URL).replace(/\/+$/, '') : '';
  const key = env.SUPABASE_SECRET_KEY || '';
  const memory = new Map(); // `${user} ${period}` -> { used, tries }
  const days = new Map(); // 'YYYY-MM-DD' -> dollars spent on free searches

  /** One server-only database function. undefined when the database can't be used. */
  async function rpc(name, body) {
    if (!url || !key) return undefined;
    try {
      const res = await fetchImpl(`${url}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return undefined;
      return res.status === 204 ? null : await res.json();
    } catch {
      return undefined;
    }
  }

  /** The student's current period: how many half searches it allows and when it starts again. */
  function periodFor(who) {
    const d = new Date(clock());
    if (who.plan === 'free' || who.kind === 'preview') {
      const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      return { id: `free:${d.toISOString().slice(0, 7)}`, cap: perMonth * 2, of: perMonth, per: 'month', resets: next.toISOString().slice(0, 10) };
    }
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
    const next = new Date(monday.getTime() + 7 * 86400000);
    return { id: `pro:${monday.toISOString().slice(0, 10)}`, cap: perWeek * 2, of: perWeek, per: 'week', resets: next.toISOString().slice(0, 10) };
  }
  const cell = (who, p) => {
    const k = `${who.id} ${p.id}`;
    if (!memory.has(k)) {
      if (memory.size > 20000) memory.clear();
      memory.set(k, { used: 0, tries: 0 });
    }
    return memory.get(k);
  };
  const account = (who) => who.kind !== 'preview';

  /** Reserve a search of `cities` cities. { ok, left, resets, of, per } with left in searches. */
  async function claim(who, cities = 1) {
    const p = periodFor(who);
    const amount = cities + 1;
    const about = { of: p.of, per: p.per, resets: p.resets };
    const r = account(who) ? await rpc('claim_scout', { p_user: who.id, p_period: p.id, p_amount: amount, p_cap: p.cap }) : undefined;
    const release = async (ran) => {
      const back = account(who) && r !== undefined ? await rpc('release_scout', { p_user: who.id, p_period: p.id, p_amount: amount, p_ran: ran }) : undefined;
      if (back === undefined && r === undefined) {
        const c = cell(who, p);
        c.used = Math.max(0, c.used - amount);
        if (!ran) c.tries = Math.max(0, c.tries - amount);
      }
    };
    if (r && typeof r.ok === 'boolean') return { ...about, ok: r.ok, left: r.left / 2, release };
    const c = cell(who, p);
    if (c.used + amount > p.cap || c.tries + amount > p.cap * 2) return { ...about, ok: false, left: Math.max(0, Math.min(p.cap - c.used, p.cap * 2 - c.tries)) / 2, release };
    c.used += amount;
    c.tries += amount;
    return { ...about, ok: true, left: (p.cap - c.used) / 2, release };
  }

  function room() {
    const d = new Date(clock());
    const today = d.toISOString().slice(0, 10);
    const inMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    for (const k of days.keys()) if (k.slice(0, 7) !== today.slice(0, 7)) days.delete(k);
    const month = [...days.values()].reduce((a, b) => a + b, 0);
    return month + RESERVE <= daily * Math.min(inMonth, d.getUTCDate() + 4) && (days.get(today) || 0) + RESERVE <= daily * 5;
  }

  /** Set aside money for one free search. Returns settle(cost), or null when the shared money is used up. */
  async function claimPool() {
    const day = await rpc('claim_free_pool', { p_daily: daily, p_reserve: RESERVE });
    if (day === null) return null;
    if (typeof day === 'string') return (cost) => rpc('settle_free_pool', { p_day: day, p_reserve: RESERVE, p_cost: cost });
    if (!room()) return null;
    const today = new Date(clock()).toISOString().slice(0, 10);
    days.set(today, (days.get(today) || 0) + RESERVE);
    return async (cost) => void days.set(today, Math.max(0, (days.get(today) || 0) - RESERVE + cost));
  }

  /** For the page: searches left, when they start again, and (free) whether searches are open now. */
  async function status(who) {
    const p = periodFor(who);
    const r = account(who) ? await rpc('scout_status', { p_user: who.id, p_period: p.id, p_daily: daily, p_reserve: RESERVE }) : undefined;
    const c = r || { ...cell(who, p), open: room() };
    return { left: Math.max(0, Math.min(p.cap - c.used, p.cap * 2 - c.tries)) / 2, of: p.of, per: p.per, resets: p.resets, ...(p.per === 'month' ? { open: c.open !== false } : {}) };
  }

  return { claim, claimPool, status, perMonth, perWeek };
}

/** "Monday, December 14" or "January 1". */
export const resetDay = ({ resets, per }) =>
  new Date(`${resets}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', ...(per === 'week' ? { weekday: 'long' } : {}) });
