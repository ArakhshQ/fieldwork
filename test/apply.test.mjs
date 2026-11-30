import test from 'node:test';
import assert from 'node:assert/strict';
import { createAi } from '../lib/ai.mjs';
import { applyFacts, applicationEmail } from '../lib/tools.mjs';
import { createApp, securityHeaders, gmailClientId } from '../server.mjs';
import { CREDITS, CREDIT_COST } from '../lib/pro.mjs';
import { buildMessage, validEmail } from '../public/js/gmail.js';

const json = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) });
const PAGE = 'Summer Intern, Example Labs. To apply, email your résumé to jobs@examplelabs.org by March 1. Or use https://examplelabs.org/apply/42 if you prefer.';

test('how-to-apply keeps only an address and link that are really on the page', () => {
  const ok = applyFacts({ method: 'email', email: 'jobs@examplelabs.org', url: 'https://examplelabs.org/apply/42', quote: 'To apply, email your résumé to jobs@examplelabs.org by March 1.' }, PAGE);
  assert.deepEqual(ok, { method: 'email', email: 'jobs@examplelabs.org', url: 'https://examplelabs.org/apply/42', quote: 'To apply, email your résumé to jobs@examplelabs.org by March 1.' });
  const made_up = applyFacts({ method: 'email', email: 'hr@examplelabs.org', url: 'https://evil.example/apply', quote: 'Send us money.' }, PAGE);
  assert.deepEqual(made_up, { method: 'unclear', email: '', url: '', quote: '' });
  assert.equal(applyFacts(null, PAGE).method, 'unclear');
  assert.equal(applyFacts({ method: 'online', email: 'jobs@examplelabs.org\nBcc: x@y.z' }, PAGE).email, '');
});

test('application email: checked JSON, follow-ups include the first email', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = JSON.parse(init.body);
    return json({ content: [{ type: 'text', text: JSON.stringify({ subject: 'Application: Summer Intern', body: 'Hello,\n\nI would like to apply.\n\nSam' }) }], usage: { input_tokens: 900, output_tokens: 120 } });
  };
  const ai = createAi({ apiKey: 'k', fetchImpl });
  const r = await applicationEmail(ai, { listing: { title: 'Summer Intern' }, profile: { name: 'Sam' }, resume: 'Python', kind: 'followup', previous: 'Subject: Hi\n\nFirst email' });
  assert.equal(r.email.subject, 'Application: Summer Intern');
  assert.match(seen.system, /follow up/);
  assert.match(seen.messages[0].content, /<first_email>/);
});

test('/api/pro/apply-email needs a title and costs email credits', async (t) => {
  const fetchImpl = async () => json({ content: [{ type: 'text', text: JSON.stringify({ subject: 'Application: Summer Intern', body: 'Hello, I would like to apply. Sam' }) }], usage: { input_tokens: 900, output_tokens: 120 } });
  const env = { ANTHROPIC_API_KEY: 'k', PRO_PREVIEW_CODES: 'preview-code-123' };
  const app = createApp({ env, fetchImpl, ai: createAi({ apiKey: 'k', fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (body) => fetch(base + '/api/pro/apply-email', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pro-Code': 'preview-code-123' }, body: JSON.stringify(body) });
  assert.equal((await post({ listing: {} })).status, 400);
  const ok = await post({ listing: { title: 'Summer Intern', requirements: ['Résumé'] }, profile: {}, resume: '' });
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.email.subject, 'Application: Summer Intern');
  assert.equal(data.remaining, CREDITS.preview - CREDIT_COST.email);
});

test('Gmail is switched on only with a real client ID, and only then opens the CSP to Google', async (t) => {
  assert.equal(gmailClientId({ GOOGLE_CLIENT_ID: 'nope' }), '');
  const id = '1234-abc.apps.googleusercontent.com';
  assert.equal(gmailClientId({ GOOGLE_CLIENT_ID: id }), id);
  const off = securityHeaders({})['Content-Security-Policy'];
  assert(!off.includes('google'));
  const on = securityHeaders({ GOOGLE_CLIENT_ID: id })['Content-Security-Policy'];
  assert.match(on, /script-src 'self' https:\/\/accounts\.google\.com\/gsi\/client/);
  assert.match(on, /connect-src [^;]*https:\/\/gmail\.googleapis\.com/);
  assert.match(on, /frame-src https:\/\/accounts\.google\.com\/gsi\//);

  const app = createApp({ env: { GOOGLE_CLIENT_ID: id } });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const config = await fetch(`http://127.0.0.1:${app.address().port}/api/config`).then((r) => r.json());
  assert.deepEqual(config.gmail, { clientId: id });
});

test('Gmail messages: UTF-8 subject, no header injection, optional attachment', () => {
  const decode = (raw) => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const plain = decode(buildMessage({ to: 'prof@uni.edu', subject: 'Résumé for “summer”', body: 'Hello\nThanks' }));
  assert.match(plain, /^To: prof@uni\.edu\r\nSubject: =\?UTF-8\?B\?/);
  assert.equal(Buffer.from(plain.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1], 'base64').toString(), 'Résumé for “summer”');
  assert.match(plain, /Content-Type: text\/plain; charset="UTF-8"/);
  assert.throws(() => buildMessage({ to: 'a@b.com\r\nBcc: everyone@x.com', subject: 's', body: 'b' }), /valid email/);
  assert.throws(() => buildMessage({ to: 'a@b.com', subject: '', body: 'b' }), /subject/);
  const injected = decode(buildMessage({ to: 'a@b.com', subject: 'Hi\r\nBcc: x@y.com', body: 'b' }));
  assert(!/^Bcc:/m.test(injected));
  const withFile = decode(buildMessage({ to: 'a@b.com', subject: 'Hi', body: 'See attached', attachment: { name: 'Sam "R".pdf', type: 'application/pdf', bytes: new Uint8Array([37, 80, 68, 70]) } }));
  assert.match(withFile, /multipart\/mixed; boundary="fw_[0-9a-f]+"/);
  assert.match(withFile, /filename="Sam R\.pdf"/);
  assert.match(withFile, /JVBERg==/);
  assert(validEmail('x.y+z@dept.uni.edu') && !validEmail('not an email'));
});
