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
  assert.deepEqual(config.gmail, { clientId: id, replies: false }, 'reply checks (a restricted Google scope) stay off by default');
  const withReplies = createApp({ env: { GOOGLE_CLIENT_ID: id, GMAIL_REPLY_CHECK: 'on' } });
  await new Promise((r) => withReplies.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => withReplies.close(r)));
  const on2 = await fetch(`http://127.0.0.1:${withReplies.address().port}/api/config`).then((r) => r.json());
  assert.equal(on2.gmail.replies, true);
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

import { parseAts, greenhouseForm, fillForm, isSensitive, submitSteps } from '../lib/forms.mjs';
import { docxBytes } from '../public/js/docx.js';
import { inflateRawSync } from 'node:zlib';

test('hiring-system links are recognized', () => {
  assert.deepEqual(parseAts('https://boards.greenhouse.io/acme/jobs/4043584006'), { ats: 'greenhouse', board: 'acme', job: '4043584006' });
  assert.deepEqual(parseAts('https://job-boards.greenhouse.io/acme/jobs/12?gh_src=x'), { ats: 'greenhouse', board: 'acme', job: '12' });
  assert.deepEqual(parseAts('https://boards.greenhouse.io/embed/job_app?for=acme&token=77'), { ats: 'greenhouse', board: 'acme', job: '77' });
  assert.equal(parseAts('https://jobs.lever.co/acme/abc-123').form, 'https://jobs.lever.co/acme/abc-123/apply');
  assert.equal(parseAts('https://jobs.ashbyhq.com/acme/abc').form, 'https://jobs.ashbyhq.com/acme/abc/application');
  assert.equal(parseAts('http://boards.greenhouse.io/acme/jobs/1'), null);
  assert.equal(parseAts('https://example.com/careers'), null);
});

const GH = {
  title: 'Research Intern',
  company_name: 'Acme Bio',
  questions: [
    { label: 'First Name', required: true, fields: [{ name: 'first_name', type: 'input_text' }] },
    { label: 'Resume/CV', required: true, fields: [{ name: 'resume', type: 'input_file' }, { name: 'resume_text', type: 'textarea' }] },
    { label: 'Why Acme?', required: true, fields: [{ name: 'q1', type: 'textarea' }] },
    { label: 'Are you legally authorized to work in the US?', required: true, fields: [{ name: 'q2', type: 'multi_value_single_select', values: [{ label: 'Yes', value: 1 }, { label: 'No', value: 0 }] }] },
    { label: 'Year in school', required: false, fields: [{ name: 'q3', type: 'multi_value_single_select', values: [{ label: 'Junior', value: 1 }, { label: 'Senior', value: 2 }] }] },
  ],
  compliance: [{ type: 'eeoc', questions: [{ label: 'Gender', required: false, fields: [{ type: 'multi_value_single_select', values: [{ label: 'Decline', value: 0 }] }] }] }],
};

test('Greenhouse forms come back field by field, exactly', async () => {
  let asked;
  const form = await greenhouseForm({ board: 'acme', job: '55' }, async (url) => ((asked = url), json(GH)));
  assert.equal(asked, 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/55?questions=true');
  assert.deepEqual(form.fields.map((f) => [f.label, f.type]), [['First Name', 'text'], ['Resume/CV', 'file'], ['Why Acme?', 'long'], ['Are you legally authorized to work in the US?', 'select'], ['Year in school', 'select'], ['Gender', 'select']]);
  assert.equal(form.fields.at(-1).sensitive, true);
  assert.equal(await greenhouseForm({ board: '../x', job: '1' }, async () => json(GH)), null);
});

test('drafted answers: options must match, sensitive questions and files are left to the student', async () => {
  const { fields } = await greenhouseForm({ board: 'acme', job: '55' }, async () => json(GH));
  const reply = {
    fields: [
      { label: 'First Name', answer: 'Sam' },
      { label: 'Resume/CV', answer: 'see attached' },
      { label: 'Why Acme?', answer: 'Your imaging work fits my lab experience.' },
      { label: 'Are you legally authorized to work in the US?', answer: 'Yes' },
      { label: 'Year in school', answer: 'Sophomore' },
      { label: 'Gender', answer: 'Decline' },
    ],
    coverLetter: 'Dear team, ...',
  };
  let seen;
  const ai = createAi({ apiKey: 'k', fetchImpl: async (u, init) => ((seen = JSON.parse(init.body)), json({ content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 3000, output_tokens: 900 } })) });
  const r = await fillForm(ai, { fields, listing: { title: 'Research Intern' }, profile: { name: 'Sam' }, resume: 'Imaging', today: '2026-11-30' });
  assert.equal(seen.model, 'claude-opus-5-5');
  const by = Object.fromEntries(r.fields.map((f) => [f.label, f]));
  assert.equal(by['First Name'].answer, 'Sam');
  assert.equal(by['Resume/CV'].answer, '');
  assert.match(by['Resume/CV'].why, /résumé/);
  assert.equal(by['Are you legally authorized to work in the US?'].answer, '');
  assert.equal(by['Are you legally authorized to work in the US?'].you, true);
  assert.equal(by['Year in school'].answer, '');
  assert.equal(by['Gender'].you, true);
  assert.equal(r.coverLetter, 'Dear team, ...');
  assert(isSensitive('Will you require visa sponsorship?') && isSensitive('Desired salary') && !isSensitive('Language skills') && !isSensitive('Upload a page'));
  assert.match(submitSteps('greenhouse').join(' '), /Enter manually/);
});

test('form route: Greenhouse links skip page reading and cost form credits', async (t) => {
  const fetchImpl = async (url, init) => {
    if (String(url).includes('boards-api.greenhouse.io')) return json(GH);
    if (String(url).includes('tavily')) throw new Error('should not read the page');
    return json({ content: [{ type: 'text', text: JSON.stringify({ fields: [{ label: 'First Name', answer: 'Sam' }], coverLetter: 'Hi' }) }], usage: { input_tokens: 3000, output_tokens: 900 } });
  };
  const env = { ANTHROPIC_API_KEY: 'k', PRO_PREVIEW_CODES: 'preview-code-123' };
  const app = createApp({ env, fetchImpl, ai: createAi({ apiKey: 'k', fetchImpl }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const post = (body) => fetch(`http://127.0.0.1:${app.address().port}/api/pro/form`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pro-Code': 'preview-code-123' }, body: JSON.stringify(body) });
  assert.equal((await post({ url: 'not a link' })).status, 400);
  const res = await post({ url: 'https://boards.greenhouse.io/acme/jobs/55', listing: { title: 'Research Intern' } });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.form.source, 'exact');
  assert.equal(data.form.fields.length, 6);
  assert.equal(data.remaining, CREDITS.preview - CREDIT_COST.form);
});

test('the cover letter downloads as a real .docx', () => {
  const bytes = Buffer.from(docxBytes('Dear team,\n\nI <love> R&D.\nSam'));
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  const names = [];
  let at = 0;
  let doc = '';
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLen = bytes.readUInt16LE(at + 26);
    const name = bytes.subarray(at + 30, at + 30 + nameLen).toString();
    const data = bytes.subarray(at + 30 + nameLen, at + 30 + nameLen + size);
    names.push(name);
    if (name === 'word/document.xml') doc = data.toString();
    at += 30 + nameLen + size;
  }
  assert.deepEqual(names, ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
  assert.match(doc, /I &lt;love&gt; R&amp;D\./);
  void inflateRawSync;
});

import { readApplyLinks, findApplyLinks, publicHttps, privateAddress } from '../lib/applylinks.mjs';

const LISTING_HTML = `<html><body><h1>R&amp;D Intern</h1>
<a href="/about">About us</a>
<a href="https://boards.greenhouse.io/acme/jobs/55" class="btn">Apply now</a>
<a href="/careers/rd-intern/apply">Start your application</a>
<a href="mailto:Internships@AcmeDevices.com?subject=Hi">Email us</a>
<p>Questions? careers@acmedevices.com or noreply@acmedevices.com</p>
<a href="javascript:void(0)">Apply</a></body></html>`;

test('apply links: finds the form and the email on a listing page', () => {
  const r = readApplyLinks(LISTING_HTML, 'https://www.acmedevices.com/careers/rd-intern');
  assert.equal(r.links[0].url, 'https://boards.greenhouse.io/acme/jobs/55');
  assert(r.links.some((l) => l.url === 'https://www.acmedevices.com/careers/rd-intern/apply'));
  assert.deepEqual(r.emails, ['internships@acmedevices.com', 'careers@acmedevices.com']);
  const onAts = readApplyLinks('<p>Fill this in</p>', 'https://jobs.lever.co/acme/123');
  assert.equal(onAts.links[0].url, 'https://jobs.lever.co/acme/123');
});

test('apply links: only public https pages are fetched', async () => {
  assert.equal(publicHttps('http://acme.com'), null);
  assert.equal(publicHttps('https://localhost/x'), null);
  assert.equal(publicHttps('https://10.0.0.1/x'), null);
  assert.equal(publicHttps('https://acme.com:8443/x'), null);
  assert(publicHttps('https://acme.com/jobs'));
  assert(privateAddress('127.0.0.1') && privateAddress('192.168.1.4') && privateAddress('::1') && privateAddress('::ffff:10.0.0.2') && !privateAddress('93.184.216.34'));
  let fetched = 0;
  const fetchImpl = async () => (fetched++, { ok: true, status: 200, headers: { get: () => 'text/html' }, text: async () => LISTING_HTML });
  const internal = await findApplyLinks('https://jobs.acme.com/x', fetchImpl, { lookup: async () => [{ address: '10.1.2.3' }] });
  assert.equal(internal.read, false);
  assert.equal(fetched, 0);
  const ok = await findApplyLinks('https://jobs.acme.com/x', fetchImpl, { lookup: async () => [{ address: '93.184.216.34' }] });
  assert.equal(ok.read, true);
  assert.equal(ok.emails[0], 'internships@acmedevices.com');
  // Redirects to a private address are not followed.
  const redirect = async (url) => (fetched++, url.includes('jobs.acme.com') ? { ok: false, status: 302, headers: { get: () => 'https://intranet.acme.internal/' } } : { ok: true, status: 200, headers: { get: () => 'text/html' }, text: async () => LISTING_HTML });
  assert.equal((await findApplyLinks('https://jobs.acme.com/x', redirect, { lookup: async () => [{ address: '93.184.216.34' }] })).read, false);
});

test('/api/apply-links is free, same-origin and rate limited', async (t) => {
  const fetchImpl = async () => ({ ok: true, status: 200, headers: { get: () => 'text/html' }, text: async () => LISTING_HTML });
  const app = createApp({ env: {}, fetchImpl, lookup: async () => [{ address: '93.184.216.34' }] });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (body, headers = {}) => fetch(base + '/api/apply-links', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({ url: 'https://acme.com/jobs' }, { Origin: 'https://evil.com' })).status, 403);
  assert.equal((await post({ url: 'http://acme.com' })).status, 400);
  const res = await post({ url: 'https://www.acmedevices.com/careers/rd-intern' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.links[0].url, 'https://boards.greenhouse.io/acme/jobs/55');
  for (let i = 0; i < 39; i++) await post({ url: 'https://acme.com/jobs' });
  assert.equal((await post({ url: 'https://acme.com/jobs' })).status, 429);
});
