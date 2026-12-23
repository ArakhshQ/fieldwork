// Builds mobile/www, the pages bundled inside the Android/iPhone app, from ../public.
// The app shows the same Internium as the website, plus mobile/shell (see app-shell.js),
// and calls the API on FIELDWORK_SITE (default: the live site).
//
//   node scripts/build-web.mjs            (then: npx cap sync)
//   FIELDWORK_SITE=https://example.com node scripts/build-web.mjs
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mobile = path.resolve(here, '..');
const pub = path.resolve(mobile, '../public');
const out = path.join(mobile, 'www');

const capConfig = JSON.parse(await readFile(path.join(mobile, 'capacitor.config.json'), 'utf8'));
const site = String(process.env.FIELDWORK_SITE || 'https://internium.app').replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(site)) throw new Error(`FIELDWORK_SITE must be an https address, got ${site}`);

// Only what the app itself shows. Policy pages, pricing and the admin open on the website.
const KEEP = ['index.html', 'style.css', 'ds.css', 'app.css', 'studio.css', 'landing.css', 'atlas.css', 'craft.css', 'js', 'fonts', 'vendor', 'favicon.svg', 'favicon.ico', 'icon-192.png', 'apple-touch-icon.png'];
const DROP_JS = new Set(['admin.js', 'contract-page.js', 'site.js', 'schools-page.js']);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const name of KEEP)
  await cp(path.join(pub, name), path.join(out, name), {
    recursive: true,
    filter: (src) => !(path.dirname(src).endsWith(`${path.sep}js`) && DROP_JS.has(path.basename(src))),
  });
await cp(path.join(mobile, 'shell', 'app-shell.js'), path.join(out, 'app-shell.js'));
// The phone shell's own rules ship as app-shell.css (public/app.css is the website's app view styles).
await cp(path.join(mobile, 'shell', 'app.css'), path.join(out, 'app-shell.css'));

const config = {
  api: site,
  site,
  // Sign-in comes back to the app at this address (AndroidManifest.xml, Supabase redirect URLs).
  authRedirect: `${capConfig.appId}://auth`,
};
await writeFile(path.join(out, 'app-config.js'), `window.FIELDWORK_APP_CONFIG = ${JSON.stringify(config)};\n`);

const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ${site} https://*.supabase.co blob: data:`,
  "object-src 'none'",
  "base-uri 'self'",
  "frame-src 'none'",
].join('; ');

let html = await readFile(path.join(pub, 'index.html'), 'utf8');
const before = html;
html = html
  .replace(/\s*<meta property="og:[^>]*\/>/g, '')
  .replace(/\s*<meta name="twitter:[^>]*\/>/g, '')
  // For search engines only, and it names the price, which the app must not.
  .replace(/\s*<script type="application\/ld\+json">[^<]*<\/script>/, '')
  .replace(/\s*<link rel="canonical"[^>]*\/>/, '')
  .replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`)
  .replace('<link rel="stylesheet" href="/craft.css" />', '<link rel="stylesheet" href="/craft.css" />\n    <link rel="stylesheet" href="/app-shell.css" />')
  .replace(/(\s*)<script src="\/vendor\//, '$1<script src="/app-config.js"></script>$1<script src="/app-shell.js"></script>$1<script src="/vendor/');
for (const must of ['app-shell.js', 'app-shell.css', 'Content-Security-Policy']) if (!html.includes(must)) throw new Error(`index.html changed shape; couldn't add ${must}`);
if (html.includes('ld+json')) throw new Error('The search-engine data block must not ship in the app');
if (html === before) throw new Error('index.html was not changed');
await writeFile(path.join(out, 'index.html'), html);

console.log(`Built ${path.relative(process.cwd(), out) || 'www'} for ${site} (${capConfig.appId})`);
