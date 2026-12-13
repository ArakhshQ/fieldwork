// The owner's Local Scout comparison: the same request through the old search and the new one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';
import { createPro } from '../lib/pro.mjs';
import { MODELS } from '../lib/ai.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pub', SUPABASE_SECRET_KEY: 'secret', ADMIN_EMAILS: 'owner@internium.app', TAVILY_API_KEY: 't' };

test('scout-compare: owner only; runs both searches on one request and reports cost and postings for each', async (t) => {
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname === '/auth/v1/user') {
      const who = init.headers.Authorization.slice(7);
      return who === 'owner' ? json({ id: 'u-owner', email: 'owner@internium.app' }) : who === 'student' ? json({ id: 'u-1', email: 'sam@gmail.com' }) : json({}, 401);
    }
    if (u.hostname === 'api.tavily.com') return json({ results: [] });
    return json(null);
  };
  const models = [];
  const ai = {
    enabled: true,
    agent: async (o) => {
      models.push(o.model);
      return { text: JSON.stringify({ postings: [{ url: `https://acme.com/jobs/${models.length}`, title: 'Intern', employer: 'Acme', why: '' }], contacts: [] }), cost: o.model === MODELS.best ? 1.4 : 0.07 };
    },
    json: async () => ({ value: {}, cost: 0 }),
  };
  const app = createApp({ env: ENV, fetchImpl, ai, pro: createPro({ env: ENV, fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (who, body) => fetch(`${base}/api/admin/scout-compare`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', Authorization: `Bearer ${who}` }, body: JSON.stringify(body) });

  assert.equal((await post('student', { field: 'marketing', city: 'Boston', state: 'MA' })).status, 403);
  assert.equal((await post('owner', { field: '', city: 'Boston', state: 'MA' })).status, 400);
  assert.equal(models.length, 0, 'nothing is spent on a refused request');

  const r = await (await post('owner', { field: 'marketing', city: 'Boston', state: 'MA' })).json();
  assert.deepEqual(r.wishes, { field: 'marketing', city: 'Boston', state: 'MA' });
  assert.equal(models.filter((m) => m === MODELS.best).length, 1, 'the old search: one long Opus search');
  assert.equal(models.filter((m) => m === MODELS.fast).length, 4, 'the new search: four short Sonnet searches');
  assert.ok(Math.abs(r.classic.usd - 1.4) < 0.001 && Math.abs(r.split.usd - 0.28) < 0.001);
  assert.equal(r.classic.found, 1);
  assert.equal(r.split.found, 4);
  for (const side of [r.classic, r.split]) assert.ok(side.ok && Array.isArray(side.postings) && typeof side.seconds === 'number');
});
