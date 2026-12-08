// What Google's app review looks for (support.google.com/cloud/answer/13807376 and 13806988). It may
// read the pages without running scripts, so all of it has to be in the HTML the server sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const page = (f) => readFile(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('the home page names the app, explains it and its Google access, and links to the privacy policy', async () => {
  const html = await page('index.html');
  const home = html.slice(html.indexOf('id="view-home"'), html.indexOf('id="view-discover"'));
  assert.match(home, /<h1[^>]*>Internium: /);
  assert.match(home, /Internium helps students find internships/);
  assert.match(home, /Why Internium asks for Google access/);
  assert.match(home, /href="\/privacy"/);
  assert.doesNotMatch(html.match(/<section id="view-home"[^>]*>/)[0], /hidden/);
  // The script must not swap the heading for one without the name.
  assert.match(await page('js/home.js'), /'Internium: find internships and research near you'/);
});

test('the privacy policy covers Google user data from access to deletion, and doesn’t contradict it', async () => {
  const html = await page('privacy.html');
  for (const part of ['Internium privacy policy', 'Google user data', 'gmail.send', 'What we access', 'How it’s stored and protected', 'Who it’s shared with', 'How long we keep it', 'Limited Use', 'myaccount.google.com'])
    assert.ok(html.includes(part), part);
  assert.doesNotMatch(html, /does not submit applications or\s+send email for you/);
});
