// POST /api/scout/lite — the free Local Scout: one search a day for each
// signed-in student. Signing in is what makes "one a day" mean something (a
// cleared browser no longer gets a fresh search), and the shared daily cap for
// all free searches (FREE_SCOUT_DAILY_USD, default $3, and FREE_SCOUTS_PER_DAY,
// default 30) protects the budget on top of the overall AI_DAILY_BUDGET_USD.
//
// When SUPABASE_SECRET_KEY is set and supabase/005_free_scout.sql has been run,
// the counts live in the database, so a restart or redeploy doesn't reset them.
// Otherwise they're kept in memory.
import { AiError } from './ai.mjs';
import { scoutWishes, runScoutLite } from './scout.mjs';

export function createScoutLite({ env = {}, clock = Date.now, fetchImpl: dbFetch } = {}) {
  const dollars = Number(env.FREE_SCOUT_DAILY_USD) || 3;
  const runs = Number(env.FREE_SCOUTS_PER_DAY) || 30;
  const dbUrl = env.SUPABASE_URL ? String(env.SUPABASE_URL).replace(/\/+$/, '') : '';
  const dbKey = env.SUPABASE_SECRET_KEY || '';
  let day = '';
  let spent = 0;
  let count = 0;
  let users = new Set();
  const today = () => {
    const d = new Date(clock()).toISOString().slice(0, 10);
    if (d !== day) {
      day = d;
      spent = 0;
      count = 0;
      users = new Set();
    }
    return d;
  };

  // Database counts, for real accounts. Returns null when the database can't be
  // used (no secret key, 005 not run yet, Supabase down), so memory takes over.
  async function rpc(fetchImpl, name, body) {
    if (!dbUrl || !dbKey) return null;
    try {
      const res = await (dbFetch || fetchImpl)(`${dbUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: dbKey, Authorization: `Bearer ${dbKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      return res.status === 204 ? 'done' : await res.json();
    } catch {
      return null;
    }
  }

  async function claim(who, fetchImpl) {
    today();
    if (spent >= dollars || count >= runs) return 'busy';
    if (who.kind !== 'preview') {
      const r = await rpc(fetchImpl, 'claim_free_scout', { p_user: who.id, p_max_runs: runs, p_max_usd: dollars });
      if (r === 'ok' || r === 'used' || r === 'busy') {
        if (r === 'ok') {
          count++;
          users.add(who.id);
        }
        return r;
      }
    }
    if (users.has(who.id)) return 'used';
    users.add(who.id);
    count++;
    return 'ok';
  }

  async function finish(who, cost, keep, fetchImpl) {
    spent += cost;
    if (!keep) {
      users.delete(who.id);
      count = Math.max(0, count - 1);
    }
    if (who.kind !== 'preview') await rpc(fetchImpl, 'finish_free_scout', { p_user: who.id, p_cost: cost, p_keep: keep });
  }

  async function handle(req, res, ctx) {
    const { send, ai, pro, env: e, fetchImpl, headers } = ctx;
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return send(403, { error: 'Cross-origin requests are not allowed.' });
      } catch {
        return send(403, { error: 'Cross-origin requests are not allowed.' });
      }
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, { error: 'Send JSON.' });
    if (!ai.enabled || !e.TAVILY_API_KEY) return send(503, { error: 'Local Scout isn’t switched on yet.', code: 'ai_not_configured' });
    let input;
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 8000) return send(413, { error: 'That’s too large to send.' });
      }
      input = JSON.parse(raw || '{}');
    } catch {
      return send(400, { error: 'Send JSON.' });
    }
    let wishes;
    try {
      // Free searches cover one area; any other cities come back as "dropped" so the student is told.
      wishes = scoutWishes(input?.wishes && typeof input.wishes === 'object' ? input.wishes : {}, { maxPlaces: 1 });
    } catch (err) {
      return send(err.status || 400, { error: err.message, code: err.code });
    }
    const who = await pro.identify(req);
    if (!who) return send(401, { error: 'Sign in to use your free daily Local Scout search.', code: 'signin_required' });

    const date = today();
    if (pro.budgetLeft() <= 0) return send(429, { error: 'Today’s free Local Scout searches are all used. Try again tomorrow, or go Pro.', code: 'free_busy' });
    const claimed = await claim(who, fetchImpl);
    if (claimed === 'used')
      return send(429, {
        error: 'You’ve used today’s free Local Scout search. You get another tomorrow, or go Pro for full searches with fit ranking.',
        code: 'free_used',
      });
    if (claimed !== 'ok') return send(429, { error: 'Today’s free Local Scout searches are all used. Try again tomorrow, or go Pro.', code: 'free_busy' });

    res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    const emit = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    const beat = setInterval(() => res.write(': still working\n\n'), 15000);
    const log = (cost) => {
      pro.record(cost);
      console.log(`AI scout-lite $${cost.toFixed(4)} (free)`);
    };
    try {
      const result = await runScoutLite(ai, { wishes, today: date, tavilyKey: e.TAVILY_API_KEY, fetchImpl, progress: (stage, text) => emit({ stage, text }) });
      log(result.cost);
      const empty = !result.postings.length;
      await finish(who, result.cost, !empty, fetchImpl); // nothing found: the free search comes back
      emit({ done: true, lite: true, postings: result.postings, contacts: [], stats: result.stats, refunded: empty, dropped: wishes.dropped });
    } catch (err) {
      const cost = err.cost || 0;
      log(cost);
      await finish(who, cost, false, fetchImpl);
      emit({ error: err instanceof AiError ? err.message : 'Something went wrong. Your free search is still available. Try again.' });
    } finally {
      clearInterval(beat);
    }
    res.end();
  }

  return { handle };
}
