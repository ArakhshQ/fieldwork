// How often Local Scout may run. It is the most expensive tool, so it has its own limits on top of
// credits:
//  - Free: FREE_SCOUTS_PER_MONTH searches a month for each student (4), and FREE_SCOUT_DAILY_USD a
//    day ($3) for all free searches together. Money a quiet day doesn't use carries over to busier
//    days in the same month.
//  - Pro subscribers: PRO_SCOUTS_PER_MONTH searches a month (60), included in the plan: they don't
//    spend credits. Each extra city in one search counts as half a search.
//  - Diamond subscribers: no monthly limit. To stop abuse there is a fair-use limit of
//    DIAMOND_SCOUTS_PER_DAY searches a day (10), which the Plans page and the terms state.
//  - School plans and the old pilot: PRO_SCOUT_WEEKLY_USD a week ($2) of what the searches really cost us,
//    starting again every Monday (UTC). A search may start while any of the week is left; if it goes
//    over, the extra comes off the next week. Students see only how much of the week they've used,
//    never the dollars. A deep search with more cities simply uses more of it.
// A search that finds nothing or fails is given back, up to as much again as the limit.
//
// Counts live in the database (supabase/017_scout_limits.sql). Without it they're kept in memory.

const RESERVE = 0.25; // what one free search is expected to cost at most, set aside while it runs
// What a Pro search is expected to cost, set aside while it runs (so two at once can't both slip in):
// the first city, then each extra city.
const PRO_RESERVE = [0.8, 0.4];
const cents = (n) => Math.round(Number(n || 0) * 10000) / 10000;
const whole = (v, fallback) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : fallback);

export function createScoutLimits({ env = {}, fetchImpl = fetch, clock = Date.now } = {}) {
  const perMonth = whole(env.FREE_SCOUTS_PER_MONTH, 4);
  const weekly = Number(env.PRO_SCOUT_WEEKLY_USD) > 0 ? Number(env.PRO_SCOUT_WEEKLY_USD) : 2;
  const daily = Number(env.FREE_SCOUT_DAILY_USD) || 3;
  const connects = whole(env.FREE_CONNECTS_PER_MONTH, 2);
  const proMonth = whole(env.PRO_SCOUTS_PER_MONTH, 60);
  const diamondDay = whole(env.DIAMOND_SCOUTS_PER_DAY, 10);
  // Diamond has two and a half times Pro's week, like its credits.
  const weekOf = (who) => (who?.tier === 'diamond' ? weekly * 2.5 : weekly);
  const url = env.SUPABASE_URL ? String(env.SUPABASE_URL).replace(/\/+$/, '') : '';
  const key = env.SUPABASE_SECRET_KEY || '';
  const memory = new Map(); // `${user} ${period}` -> { used, tries, usd, spent }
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
    // A week pass: a few searches for the whole pass.
    if (who.kind === 'subscriber' && who.pass) {
      const ends = String(who.pass.endsAt || '').slice(0, 10) || d.toISOString().slice(0, 10);
      return { id: `pass:${ends}`, cap: who.pass.scouts * 2, of: who.pass.scouts, per: 'pass', resets: ends };
    }
    // Paying subscribers: a number of searches, counted in halves like the free ones.
    if (who.kind === 'subscriber' && who.tier === 'diamond') {
      const tomorrow = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
      return { id: `diamond:${d.toISOString().slice(0, 10)}`, cap: diamondDay * 2, of: diamondDay, per: 'day', resets: tomorrow.toISOString().slice(0, 10), unlimited: true };
    }
    if (who.kind === 'subscriber') {
      const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      return { id: `pro:${d.toISOString().slice(0, 7)}`, cap: proMonth * 2, of: proMonth, per: 'month', resets: next.toISOString().slice(0, 10) };
    }
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
    const week = (n) => new Date(monday.getTime() + n * 7 * 86400000).toISOString().slice(0, 10);
    return { id: `pro:${week(0)}`, prev: `pro:${week(-1)}`, per: 'week', resets: week(1) };
  }
  const cell = (who, p) => {
    const k = `${who.id} ${p.id}`;
    if (!memory.has(k)) {
      if (memory.size > 20000) memory.clear();
      memory.set(k, { used: 0, tries: 0, usd: 0, spent: 0 });
    }
    return memory.get(k);
  };
  const account = (who) => who.kind !== 'preview';

  /** How much of a Pro week is used, 0 to 1, from that week's cost and what last week went over. */
  const share = (usd, prev, budget = weekly) => Math.min(1, Math.round(((usd + Math.max(0, prev - budget)) / budget) * 100) / 100);

  /**
   * Pro: set money aside for a search of `cities` cities. { ok, used, per, resets, settle(cost), release(ran) }.
   * settle(cost) swaps what was set aside for the real cost; release(true) gives a search that found
   * nothing back (it still counts toward the "as much again" cap); release(false) undoes one that never ran.
   */
  async function claimWeek(who, cities = 1) {
    const p = periodFor(who);
    let held = cents(PRO_RESERVE[0] + PRO_RESERVE[1] * Math.max(0, cities - 1));
    const about = { per: p.per, resets: p.resets };
    const budget = weekOf(who);
    const r = await rpc('claim_scout_usd', { p_user: who.id, p_period: p.id, p_prev: p.prev, p_budget: budget, p_reserve: held });
    const db = !!(r && typeof r.ok === 'boolean');
    const adjust = async (usd, spent) => {
      if (db) return void (await rpc('adjust_scout_usd', { p_user: who.id, p_period: p.id, p_usd: usd, p_spent: spent }));
      const c = cell(who, p);
      c.usd = cents(Math.max(0, c.usd + usd));
      c.spent = cents(Math.max(0, c.spent + spent));
    };
    let ok;
    let used;
    if (db) ({ ok, used } = r);
    else {
      const c = cell(who, p);
      const before = cell(who, { id: p.prev }).usd;
      ok = c.usd + Math.max(0, before - budget) < budget && c.spent < budget * 2;
      if (ok) (c.usd = cents(c.usd + held)), (c.spent = cents(c.spent + held));
      used = share(c.usd, before, budget);
    }
    let open = ok;
    return {
      ...about,
      ok,
      used: Math.min(1, Number(used) || 0),
      async settle(cost) {
        if (!open) return;
        const real = cents(Math.max(0, Number(cost) || 0));
        await adjust(real - held, real - held);
        held = real;
      },
      async release(ran) {
        if (!open) return;
        open = false;
        await adjust(-held, ran ? 0 : -held);
      },
    };
  }

  /** Reserve a search of `cities` cities. Free: { ok, left, resets, of, per } with left in searches. Pro: see claimWeek. */
  async function claim(who, cities = 1) {
    const p = periodFor(who);
    if (p.per === 'week') return account(who) ? claimWeek(who, cities) : { ok: true, per: p.per, resets: p.resets, used: 0, settle: async () => {}, release: async () => {} };
    const amount = cities + 1;
    const about = { of: p.of, per: p.per, resets: p.resets, settle: async () => {} };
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

  /** For the page. Free: searches left, when they start again and whether searches are open now. Pro: how much of the week is used. */
  async function status(who) {
    const p = periodFor(who);
    if (p.per === 'week') {
      const r = account(who) ? await rpc('pro_scout_status', { p_user: who.id, p_period: p.id, p_prev: p.prev, p_budget: weekOf(who) }) : undefined;
      const used = r && typeof r.used === 'number' ? Math.min(1, r.used) : share(cell(who, p).usd, cell(who, { id: p.prev }).usd, weekOf(who));
      return { used, per: p.per, resets: p.resets };
    }
    const r = account(who) ? await rpc('scout_status', { p_user: who.id, p_period: p.id, p_daily: daily, p_reserve: RESERVE }) : undefined;
    const c = r || { ...cell(who, p), open: room() };
    // "open" is about the money shared by all free searches; it doesn't apply to subscribers.
    return {
      left: Math.max(0, Math.min(p.cap - c.used, p.cap * 2 - c.tries)) / 2,
      of: p.of,
      per: p.per,
      resets: p.resets,
      ...(p.unlimited ? { unlimited: true } : {}),
      ...(who.kind === 'subscriber' ? {} : { open: c.open !== false }),
    };
  }

  // Connect on Free: a few searches a month for each account, counted like free Local Scout searches
  // (the same database functions, with a period of its own).
  const connectPeriod = () => {
    const d = new Date(clock());
    return { id: `connect:${d.toISOString().slice(0, 7)}`, cap: connects, resets: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10) };
  };
  /** Reserve one free Connect search: { ok, left, of, resets, release(ran) }. */
  async function claimConnect(who) {
    const p = connectPeriod();
    const about = { of: p.cap, per: 'month', resets: p.resets };
    const r = await rpc('claim_scout', { p_user: who.id, p_period: p.id, p_amount: 1, p_cap: p.cap });
    const db = !!(r && typeof r.ok === 'boolean');
    const release = async (ran) => {
      if (db) return void (await rpc('release_scout', { p_user: who.id, p_period: p.id, p_amount: 1, p_ran: ran }));
      const c = cell(who, p);
      c.used = Math.max(0, c.used - 1);
      if (!ran) c.tries = Math.max(0, c.tries - 1);
    };
    if (db) return { ...about, ok: r.ok, left: Math.max(0, r.left), release };
    const c = cell(who, p);
    if (c.used + 1 > p.cap || c.tries + 1 > p.cap * 2) return { ...about, ok: false, left: 0, release };
    c.used += 1;
    c.tries += 1;
    return { ...about, ok: true, left: p.cap - c.used, release };
  }
  /** Free Connect searches left this month, for the page. */
  async function connectStatus(who) {
    const p = connectPeriod();
    const r = await rpc('scout_status', { p_user: who.id, p_period: p.id, p_daily: daily, p_reserve: RESERVE });
    const c = r || cell(who, p);
    return { left: Math.max(0, Math.min(p.cap - c.used, p.cap * 2 - c.tries)), of: p.cap, resets: p.resets };
  }

  return { claim, claimPool, status, claimConnect, connectStatus, perMonth, weekly, connects, proMonth, diamondDay };
}

/** "Monday, December 14" or "January 1". */
export const resetDay = ({ resets, per }) =>
  new Date(`${resets}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', ...(per === 'week' ? { weekday: 'long' } : {}) });
