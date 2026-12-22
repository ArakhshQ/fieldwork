// Every browser module imports what it calls. A shared function used without its import passes
// `node --check` but throws in the browser (on 21 Dec 2026 pro.js called scheduleTrialOffer without
// importing it, which stopped the home page's start-up before sign-in was set up).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../public/js/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const src = Object.fromEntries(files.map((f) => [f, strip(readFileSync(new URL(f, dir), 'utf8'))]));

test('every module imports the shared functions it calls', () => {
  const exported = new Set();
  for (const f of files) {
    for (const m of src[f].matchAll(/export (?:async )?(?:function\*? |const |let |class )(\w+)/g)) if (m[1].length > 2) exported.add(m[1]);
  }
  const missing = [];
  for (const f of files) {
    const s = src[f];
    const known = new Set();
    const names = (list) => list.split(',').map((n) => n.trim().split(/\s+as\s+|\s*:\s*|\s*=/).pop().trim());
    for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from/g)) for (const n of names(m[1])) known.add(n);
    for (const m of s.matchAll(/(?:const|let|var)\s*\{([^}]*)\}\s*=/g)) for (const n of names(m[1])) known.add(n);
    for (const m of s.matchAll(/(?:function\*?\s+|const\s+|let\s+|var\s+|class\s+)(\w+)/g)) known.add(m[1]);
    for (const m of s.matchAll(/[(,]\s*(\w+)\s*(?=[,)=])/g)) known.add(m[1]); // parameters
    for (const name of exported) {
      if (known.has(name)) continue;
      if (new RegExp('(?<![.A-Za-z0-9_$])' + name + '[(]').test(s)) missing.push(`${f} calls ${name}() without importing it`);
    }
  }
  assert.deepEqual(missing, []);
});

test('the free-trial line at the top replaces the launch-offer line', () => {
  const page = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  for (const p of ['public/index.html', 'public/pricing.html', 'lib/seo.mjs']) {
    const s = page(p);
    assert.match(s, /class="offer-bar" href="\/#plans\/trial"[^>]*><strong>Try Pro free for 3 days\.<\/strong> Then \$19\.99 a month\./, p);
    assert.ok(!s.includes('<strong>Launch offer:</strong>'), `${p} no longer has the launch-offer line`);
  }
  assert.match(src['pro.js'], /import \{ scheduleTrialOffer \} from '\.\/trial-offer\.js';/);
  assert.match(src['pro.js'], /hideOffer\(\)/, 'the app hides the line for anyone who cannot start a trial');
  assert.match(src['trial-offer.js'], /if \(!open\) hideOffer\(\);/, 'so do the other pages');
  assert.match(src['trial-offer.js'], /timer = setTimeout\(fire, 4000\)/, 'the card waits for another window to close instead of giving up');
});
