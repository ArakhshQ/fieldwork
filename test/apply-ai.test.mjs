import test from 'node:test';
import assert from 'node:assert/strict';
import { createAi } from '../lib/ai.mjs';
import { createApp } from '../server.mjs';
import { CREDITS, CREDIT_COST } from '../lib/pro.mjs';
import { findListing } from '../lib/pro-routes.mjs';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const PAGE = 'NIH Summer Internship Program. Open to students 16 and older. Apply by March 1, 2027 through the online application. Submit your résumé and a cover letter. '.repeat(4);

test('a listing is found from its title, skipping job boards that hide postings', async () => {
  const fetchImpl = async (url, init) => {
    assert.equal(String(url), 'https://api.tavily.com/search');
    const body = JSON.parse(init.body);
    assert.match(body.query, /NIH Summer Internship Program application/);
    assert.ok(body.exclude_domains.includes('linkedin.com'));
    return json({ results: [{ url: 'https://www.linkedin.com/jobs/view/1' }, { url: 'http://insecure.example/x' }, { url: 'https://www.training.nih.gov/sip' }] });
  };
  assert.equal(await findListing('NIH Summer Internship Program', { tavilyKey: 't', fetchImpl }), 'https://www.training.nih.gov/sip');
  assert.equal(await findListing('NIH', { tavilyKey: 't', fetchImpl }), '', 'too short to look up');
  assert.equal(await findListing('NIH Summer Internship Program', { tavilyKey: '', fetchImpl }), '');
  assert.equal(await findListing('NIH Summer Internship Program', { tavilyKey: 't', fetchImpl: async () => json({ results: [] }) }), '');
});

function server(t, { found = true } = {}) {
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://api.tavily.com/search') return json({ results: found ? [{ url: 'https://www.training.nih.gov/sip' }] : [] });
    if (u === 'https://api.tavily.com/extract') return json({ results: [{ url: JSON.parse(init.body).urls[0], raw_content: PAGE }] });
    if (u === 'https://api.anthropic.com/v1/messages')
      return json({
        content: [{ type: 'text', text: JSON.stringify({ title: 'NIH Summer Internship Program', organization: 'NIH', eligibility: { verdict: 'likely', summary: 'Students 16+', reasons: [], quotes: [] }, deadline: {}, requirements: [], questions: [], plan: [], tips: [], apply: { method: 'online' } }) }],
        usage: { input_tokens: 3000, output_tokens: 600 },
      });
    // The page's own links (findApplyLinks) aren't needed here.
    return json({}, 404);
  };
  const env = { ANTHROPIC_API_KEY: 'k', TAVILY_API_KEY: 't', PRO_PREVIEW_CODES: 'preview-code-123' };
  const app = createApp({ env, fetchImpl, ai: createAi({ apiKey: 'k', fetchImpl }), lookup: async () => [{ address: '93.184.216.34', family: 4 }] });
  return new Promise((r) => app.listen(0, '127.0.0.1', r)).then(() => {
    t.after(() => new Promise((r) => app.close(r)));
    const base = `http://127.0.0.1:${app.address().port}`;
    const headers = { 'Content-Type': 'application/json', 'X-Pro-Code': 'preview-code-123' };
    return {
      post: (body) => fetch(base + '/api/pro/application', { method: 'POST', headers, body: JSON.stringify(body) }),
      credits: async () => (await fetch(base + '/api/pro/status', { headers }).then((r) => r.json())).remaining.credits,
    };
  });
}

test('the application builder works from a title alone and says which link it found', async (t) => {
  const { post, credits } = await server(t);
  assert.equal((await post({ title: 'NIH' })).status, 400, 'a title that short is not enough');
  const res = await post({ title: 'NIH Summer Internship Program' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.found, 'https://www.training.nih.gov/sip');
  assert.equal(data.application.title, 'NIH Summer Internship Program');
  assert.equal(await credits(), CREDITS.preview - CREDIT_COST.application);
});

test('if the listing can’t be found, the student is told and keeps their credits', async (t) => {
  const { post, credits } = await server(t, { found: false });
  const res = await post({ title: 'Some Program Nobody Has Heard Of' });
  assert.equal(res.status, 422);
  assert.equal((await res.json()).code, 'paste_needed');
  assert.equal(await credits(), CREDITS.preview);
});
