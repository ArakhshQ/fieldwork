// POST /api/scout/lite — the free Local Scout: one search a day per device.
// Free visitors have no accounts yet, so the per-device limit is a courtesy
// (a cleared browser gets a new device id). What actually protects the budget
// is the shared daily cap for all free searches (FREE_SCOUT_DAILY_USD, default $3,
// and FREE_SCOUTS_PER_DAY, default 30), on top of the overall AI_DAILY_BUDGET_USD.
import { AiError } from './ai.mjs';
import { scoutWishes, runScoutLite } from './scout.mjs';

const DEVICE = /^[a-z0-9-]{16,64}$/i;

export function createScoutLite({ env = {}, clock = Date.now } = {}) {
  const dollars = Number(env.FREE_SCOUT_DAILY_USD) || 3;
  const runs = Number(env.FREE_SCOUTS_PER_DAY) || 30;
  let day = '';
  let spent = 0;
  let count = 0;
  let devices = new Set();
  const today = () => {
    const d = new Date(clock()).toISOString().slice(0, 10);
    if (d !== day) {
      day = d;
      spent = 0;
      count = 0;
      devices = new Set();
    }
    return d;
  };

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
      wishes = scoutWishes(input?.wishes && typeof input.wishes === 'object' ? input.wishes : {});
    } catch (err) {
      return send(err.status || 400, { error: err.message, code: err.code });
    }
    const device = String(req.headers['x-device-id'] || '');
    if (!DEVICE.test(device)) return send(400, { error: 'Reload the page and try again.', code: 'bad_request' });

    const date = today();
    if (devices.has(device))
      return send(429, {
        error: 'You’ve used today’s free Local Scout search. You get another tomorrow, or go Pro for full searches with fit ranking.',
        code: 'free_used',
      });
    if (spent >= dollars || count >= runs || pro.budgetLeft() <= 0)
      return send(429, { error: 'Today’s free Local Scout searches are all used. Try again tomorrow, or go Pro.', code: 'free_busy' });
    devices.add(device);
    count++;

    res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    const emit = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    const beat = setInterval(() => res.write(': still working\n\n'), 15000);
    const spend = (cost) => {
      spent += cost;
      pro.record(cost);
      console.log(`AI scout-lite $${cost.toFixed(4)} (free)`);
    };
    try {
      const result = await runScoutLite(ai, { wishes, today: date, tavilyKey: e.TAVILY_API_KEY, fetchImpl, progress: (stage, text) => emit({ stage, text }) });
      spend(result.cost);
      const empty = !result.postings.length;
      if (empty) devices.delete(device); // nothing found: the free search comes back
      emit({ done: true, lite: true, postings: result.postings, contacts: [], stats: result.stats, refunded: empty });
    } catch (err) {
      spend(err.cost || 0);
      devices.delete(device);
      emit({ error: err instanceof AiError ? err.message : 'Something went wrong. Your free search is still available. Try again.' });
    } finally {
      clearInterval(beat);
    }
    res.end();
  }

  return { handle };
}
