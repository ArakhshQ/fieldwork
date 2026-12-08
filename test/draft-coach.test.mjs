import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';
import { createAi } from '../lib/ai.mjs';
import { CREDITS, CREDIT_COST } from '../lib/pro.mjs';
import { draftCoachRequest, readParts, shapeEdit } from '../lib/draft-coach.mjs';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const DRAFT = { subject: 'Summer research', body: 'Dear Professor Ray,\n\nI am a [your year] at Dartmouth.\n\nSam' };
const say = (content) => [{ role: 'user', content }];

test('only real changes to parts that exist come back', () => {
  const r = shapeEdit({ reply: 'Filled in your year.', changes: { body: DRAFT.body.replace('[your year]', 'sophomore'), subject: 'Summer research', note: 'not part of this', to: 'x@y.z' }, suggestions: ['Make it shorter', '', 5, 'b', 'c', 'd'] }, DRAFT);
  assert.deepEqual(Object.keys(r.changes), ['body']);
  assert.match(r.changes.body, /I am a sophomore at Dartmouth/);
  assert.deepEqual(r.suggestions, ['Make it shorter', 'b', 'c']);
  assert.deepEqual(shapeEdit({ reply: 'Which year are you?', changes: { body: '  ' } }, DRAFT).changes, {}, 'an empty part never wipes the draft');
  assert.throws(() => shapeEdit({}, DRAFT), /didn’t answer/);
  assert.ok(shapeEdit({ reply: 'ok', changes: { note: 'word '.repeat(90) } }, { note: 'Hi' }).changes.note.length <= 200, 'LinkedIn notes still fit');
});

test('the coach sees the draft and the student, and must not invent facts', () => {
  const r = draftCoachRequest({ parts: readParts({ ...DRAFT, evil: 'x' }), messages: say('Help me fill in the blanks'), about: 'To Jane Ray', profile: { level: 'Sophomore' } });
  assert.match(r.system, /\[your year\]/);
  assert.match(r.system, /Level: Sophomore/);
  assert.match(r.system, /Never invent/);
  assert.doesNotMatch(r.system, /evil/);
  assert.doesNotMatch(r.system, /read aloud/);
  assert.match(draftCoachRequest({ parts: DRAFT, messages: say('shorter'), voice: true }).system, /read aloud/);
});

test('one edit costs one chat use, and a failed or empty one costs nothing', async (t) => {
  let reply = { reply: 'Done.', changes: { subject: 'Summer spot in your lab' }, suggestions: [] };
  const fetchImpl = async () => (reply ? json({ content: [{ type: 'text', text: JSON.stringify(reply) }], usage: {} }) : json({}, 500));
  const app = createApp({ env: { ANTHROPIC_API_KEY: 'k', PRO_PREVIEW_CODES: 'preview-code-123' }, fetchImpl, ai: createAi({ apiKey: 'k', fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const headers = { 'Content-Type': 'application/json', 'X-Pro-Code': 'preview-code-123' };
  const post = (body, h = headers) => fetch(`${base}/api/pro/draft-coach`, { method: 'POST', headers: h, body: JSON.stringify(body) });
  const credits = async () => (await fetch(`${base}/api/pro/status`, { headers }).then((r) => r.json())).remaining.credits;

  assert.equal((await post({ parts: DRAFT, messages: say('x') }, { 'Content-Type': 'application/json' })).status, 402, 'Pro only');
  assert.equal((await post({ parts: {}, messages: say('shorter') })).status, 400);
  assert.equal((await post({ parts: DRAFT, messages: [] })).status, 400);
  assert.equal(await credits(), CREDITS.preview);
  const ok = await (await post({ parts: DRAFT, messages: say('Better subject') })).json();
  assert.equal(ok.changes.subject, 'Summer spot in your lab');
  assert.equal(await credits(), CREDITS.preview - CREDIT_COST.chat);
  reply = null;
  assert.ok((await post({ parts: DRAFT, messages: say('Again') })).status >= 500);
  assert.equal(await credits(), CREDITS.preview - CREDIT_COST.chat);
});
