import test from 'node:test';
import assert from 'node:assert/strict';
import { atInstitution, findProfiles, fromPage, pickLinkedIn, readProfile } from '../lib/profiles.mjs';
import { createAi } from '../lib/ai.mjs';
import { NOTE_MAX, fitNote, writePersonEmail } from '../lib/connect.mjs';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const jeremy = { name: 'Jeremy R. Manning', institution: 'Dartmouth College' };
const li = (slug, title, content = '') => ({ url: `https://www.linkedin.com/in/${slug}`, title, content });

test('only work profiles are read, with tidy addresses', () => {
  assert.equal(readProfile('http://uk.linkedin.com/in/jane-ray/?trk=x').url, 'https://www.linkedin.com/in/jane-ray');
  assert.equal(readProfile('https://twitter.com/janeray').url, 'https://x.com/janeray');
  assert.equal(readProfile('https://scholar.google.com/citations?hl=en&user=AbCdEf123').kind, 'scholar');
  for (const no of ['https://www.linkedin.com/school/dartmouth', 'https://www.linkedin.com/company/x', 'https://facebook.com/janeray', 'https://instagram.com/janeray', 'https://linkedin.com.evil.io/in/jane', 'javascript:alert(1)', 'https://x.com/intent/tweet'])
    assert.equal(readProfile(no), null, no);
});

test('a LinkedIn profile needs the right name and the right school', () => {
  const results = [
    li('jeremydmanning', 'Jeremy Manning - Bravura USA'),
    li('jeremy-manning-0075a477', 'Jeremy Manning - Dartmouth College | LinkedIn'),
    li('john-carey', 'John Carey - Dartmouth College'),
    li('j-manning', 'Jeremy Manning - Wells Fargo', 'Banker. Education: Dartmouth College'),
  ];
  assert.deepEqual(pickLinkedIn(results, jeremy), { kind: 'linkedin', url: 'https://www.linkedin.com/in/jeremy-manning-0075a477', from: 'search' });
  assert.equal(pickLinkedIn([results[0], results[2], results[3]], jeremy), null, 'a banker who studied there isn’t the professor');
  assert.equal(pickLinkedIn([results[1], li('other', 'Jeremy Manning - Dartmouth College')], jeremy), null, 'two that fit: we don’t guess');
  assert.ok(pickLinkedIn([li('jose', 'José Núñez, PhD - Professor at UCLA')], { name: 'Jose Nunez', institution: 'University of California, Los Angeles' }));
});

test('a city name isn’t a school', () => {
  assert.equal(atInstitution('Professor. Boston, Massachusetts', 'Boston University'), false);
  assert.equal(atInstitution('Professor at Boston University', 'Boston University'), true);
  assert.equal(atInstitution('Research scientist, Dartmouth', 'Dartmouth College'), true);
  assert.equal(atInstitution('Engineer at MIT', 'Massachusetts Institute of Technology'), true);
});

test('links on their page count only when they carry their name', () => {
  const text = 'Jane Ray [LinkedIn](https://www.linkedin.com/in/jane-ray-12) https://twitter.com/dartmouth https://www.linkedin.com/in/bob-lee https://x.com/DrJaneRay.';
  assert.deepEqual(fromPage(text, 'Jane Ray').map((p) => p.url), ['https://www.linkedin.com/in/jane-ray-12', 'https://x.com/DrJaneRay']);
});

test('their own ORCID links win, and then LinkedIn isn’t searched', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('https://pub.orcid.org/')) return json({ 'researcher-url': [{ url: { value: 'https://www.linkedin.com/in/jr-lab/' } }, { url: { value: 'https://instagram.com/jr' } }] });
    throw new Error('not needed');
  };
  const found = await findProfiles({ name: 'Jane Ray', institution: 'Dartmouth College', orcid: 'https://orcid.org/0000-0002-1825-0097' }, { fetchImpl, tavilyKey: 't' });
  assert.deepEqual(found, [{ kind: 'linkedin', url: 'https://www.linkedin.com/in/jr-lab', from: 'orcid' }]);
  assert.equal(calls.length, 1);
  // Every source down: no profiles, and no crash.
  assert.deepEqual(await findProfiles(jeremy, { fetchImpl: async () => json({}, 500), tavilyKey: 't' }), []);
});

test('one draft gives an email and a LinkedIn note that fits', async () => {
  const long = `I study neuroscience at Dartmouth and liked your work on memory. ${'It made me think about how people learn. '.repeat(6)}`;
  const fetchImpl = async () => json({ content: [{ type: 'text', text: JSON.stringify({ subject: 'Your memory work', body: 'Dear Professor Ray, ...', note: long, message: 'Thanks for connecting.' }) }], usage: {} });
  const r = await writePersonEmail(createAi({ apiKey: 'k', fetchImpl }), { name: 'Jane Ray', institution: 'Dartmouth College' }, {});
  assert.ok(r.linkedin.note.length <= NOTE_MAX && r.linkedin.note.endsWith('.'));
  assert.equal(r.linkedin.message, 'Thanks for connecting.');
  assert.ok(fitNote('word '.repeat(80)).length <= NOTE_MAX);
  assert.equal(fitNote(undefined), '');
});
