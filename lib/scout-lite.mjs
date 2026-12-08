// POST /api/scout/lite — the free Local Scout: a few searches a month for each signed-in student
// (signing in is what makes the limit mean something: a cleared browser gets no fresh searches), paid
// from money all free searches share. Both limits are in lib/scout-limits.mjs.
import { AiError } from './ai.mjs';
import { scoutWishes, runScoutLite } from './scout.mjs';
import { resetDay } from './scout-limits.mjs';

export function createScoutLite({ limits, clock = Date.now } = {}) {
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
    if (!who) return send(401, { error: 'Sign in to use your free Local Scout searches.', code: 'signin_required' });

    const date = new Date(clock()).toISOString().slice(0, 10);
    const mine = await limits.claim(who);
    if (!mine.ok)
      return send(429, { error: `You’ve used your ${mine.of} free Local Scout searches this month. You get ${mine.of} more on ${resetDay(mine)}.`, code: 'free_used' });
    // The shared money is used up, or all AI is paused for today: their search isn't counted.
    const settle = pro.budgetLeft() > 0 ? await limits.claimPool() : null;
    if (!settle) {
      await mine.release(false);
      return send(429, { error: 'Local Scout has had a busy day and opens again tomorrow. This search wasn’t counted.', code: 'free_busy' });
    }

    res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    const emit = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    const beat = setInterval(() => res.write(': still working\n\n'), 15000);
    const log = (cost) => {
      pro.record(cost, who, 'scout-free');
      console.log(`AI scout-lite $${cost.toFixed(4)} (free)`);
    };
    try {
      const result = await runScoutLite(ai, { wishes, today: date, tavilyKey: e.TAVILY_API_KEY, fetchImpl, progress: (stage, text) => emit({ stage, text }) });
      log(result.cost);
      const empty = !result.postings.length;
      await settle(result.cost);
      if (empty) await mine.release(true); // nothing found: the free search comes back
      emit({ done: true, lite: true, postings: result.postings, contacts: [], stats: result.stats, refunded: empty, dropped: wishes.dropped, left: mine.left });
    } catch (err) {
      const cost = err.cost || 0;
      log(cost);
      await settle(cost);
      await mine.release(true);
      emit({ error: err instanceof AiError ? err.message : 'Something went wrong. This search wasn’t counted. Try again.' });
    } finally {
      clearInterval(beat);
    }
    res.end();
  }

  return { handle };
}
