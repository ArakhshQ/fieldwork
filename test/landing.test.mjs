// Home (the landing): the markup other modules, the server and Google's review depend on, and the
// rules for prices on it (terms beside every trial button; nothing to buy in the phone app).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = read('public/index.html');
const home = html.slice(html.indexOf('<section id="view-home"'), html.indexOf('<!-- Discover'));

test('Home keeps every id and hook that scripts, the server and tests read', () => {
  for (const id of ['home-hello', 'home-hero', 'home-atlas', 'home-search', 'home-q', 'home-topics', 'home-board', 'home-board-rows', 'home-scan', 'home-scout', 'showcase', 'home-connect-form', 'home-connect-ask', 'home-connect-examples', 'home-pro', 'home-nudges', 'school-invite', 'home-roadmap', 'home-campus', 'home-grid', 'home-deadlines', 'home-calendar', 'home-steps', 'home-stats', 'home-ready', 'home-ring-value', 'home-season', 'home-greet', 'home-receipt', 'home-run'])
    assert.ok(home.includes(`id="${id}"`), `#${id} is on Home`);
  // The server writes the freshest rows in place of this marker (DIRECTION 6.5).
  assert.match(home, /<ol class="ds-board board-rows" id="home-board-rows"><!--atlas:board--><\/ol>/);
  assert.ok(home.indexOf('id="home-search"') < home.indexOf('id="home-scan"'), 'the search comes before the radar');
  assert.ok(home.includes('No account needed'));
});

test('the h1 is plain HTML: "Internium: Every light is a real opening."', () => {
  assert.match(home, /<h1 id="home-hello"[^>]*>Internium: <span class="lp-title-line">Every light is a real opening\.<\/span><\/h1>/);
});

test('with no JavaScript the topic chips still lead somewhere: Discover with the same words', () => {
  const chips = [...home.matchAll(/<a class="chip" href="([^"]+)" data-topic="([a-z]+)">/g)];
  assert.equal(chips.length, 8);
  for (const [, href, topic] of chips) assert.match(href, /^\/\?q=[^"]+&amp;type=all#discover$/, topic);
});

test('Home has no inline styles or scripts (the CSP blocks them)', () => {
  assert.doesNotMatch(home, /\sstyle="/);
  assert.doesNotMatch(home, /<style[\s>]/);
  assert.doesNotMatch(home, /<script[\s>]/);
});

test('every trial button on Home has its terms beside it, and the week pass says it does not renew', () => {
  const pro = home.slice(home.indexOf('id="home-pro"'), home.indexOf('class="lp-section lp-scout-band'));
  assert.match(pro, /href="#plans\/trial">Start 3-day free trial<\/a>\s*<p class="lp-terms">\$0 today\. Card needed\. 150 AI credits\. Then \$19\.99 a month unless you cancel\.<\/p>/);
  assert.match(pro, /href="#plans\/week">Get one week<\/a>/);
  assert.match(pro, /One payment, no renewal\./);
  assert.match(pro, /<s>\$24\.99<\/s>/, 'the normal price is shown struck through');
});

test('the phone app shows no prices on Home: the Pro section and price lines are web-only', () => {
  assert.match(home, /<section class="lp-section lp-pro" id="home-pro"[^>]*data-web-only[^>]*hidden>/);
  const proStart = home.indexOf('id="home-pro"');
  const proEnd = home.indexOf('lp-scout-band');
  for (const m of home.matchAll(/\$\d+(\.\d\d)?/g)) {
    const before = home.slice(0, m.index);
    const inPro = m.index > proStart && m.index < proEnd;
    const inWebOnly = before.lastIndexOf('<span data-web-only>') > before.lastIndexOf('</span>');
    assert.ok(inPro || inWebOnly, `price ${m[0]} at ${m.index} is outside the web-only parts`);
  }
  const js = read('public/js/home.js');
  assert.match(js, /if \(inApp\(\)\) for \(const n of document\.querySelectorAll\('#view-home \[data-web-only\]'\)\) n\.hidden = true;/);
  assert.match(js, /\$\('home-pro'\)\.hidden = inApp\(\) \|\| isPro\(\);/);
  const landing = read('public/js/landing/index.js');
  assert.match(landing, /if \(!inApp\(\)\) \{/, 'the receipt and the Apply Run are never built in the app');
});

test('the landing loads the atlas lazily and keeps working without it', () => {
  const hero = read('public/js/landing/hero.js');
  assert.match(hero, /await import\('\.\/atlas\.js'\)/, 'atlas.js is a dynamic import');
  assert.match(hero, /idle\(async \(\) => \{/, 'after first paint, when the browser is idle');
  assert.match(hero, /catch \{\s*return; \/\/ no atlas/, 'a missing atlas leaves the CSS night');
  assert.doesNotMatch(read('public/js/landing/index.js'), /from '\.\/atlas\.js'/, 'never a static import');
});

test('live numbers are rounded down, never hard-coded', async () => {
  const { roundDown, cleanProgram, splitPlace, morePlaces, programPlace } = await import('../public/js/landing/fx.js');
  assert.equal(roundDown(2562), 2500);
  assert.equal(roundDown(960), 960);
  assert.equal(roundDown(3464), 3400);
  assert.equal(roundDown(87), 87);
  assert.doesNotMatch(home, /\b\d{1,2},\d{3}\+/, 'no big number written into the page');
  assert.equal(cleanProgram('REU Site: Coastal Biology'), 'Coastal Biology');
  assert.equal(cleanProgram('Research experiences for undergraduates in coastal biology'), 'Coastal biology REU');
  assert.deepEqual(splitPlace('665 Clyde Avenue, Mountain View,, CA'), { city: 'Mountain View', state: 'CA' });
  assert.equal(morePlaces('Atlanta, GA; Jackson, MS; and 4 more'), 5);
  assert.deepEqual(programPlace('University of North Florida, Jacksonville, FL. Run by someone.'), { city: 'Jacksonville', state: 'FL' });
});
