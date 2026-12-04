import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server.mjs';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

test('the app bundle loads the shell before the web app, with a strict CSP', async () => {
  execFileSync(process.execPath, ['mobile/scripts/build-web.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, FIELDWORK_SITE: 'https://fieldwork.example.com' } });
  const html = await read('mobile/www/index.html');
  const order = ['app-config.js', 'app-shell.js', 'vendor/supabase', 'js/main.js'].map((s) => html.indexOf(s));
  assert.ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), 'config, shell, Supabase, then the app');
  assert.match(html, /Content-Security-Policy" content="default-src 'self'; script-src 'self';/);
  assert.match(html, /connect-src 'self' https:\/\/fieldwork\.example\.com https:\/\/\*\.supabase\.co/);
  assert.doesNotMatch(html, /og:image/);
  const cfg = await read('mobile/www/app-config.js');
  const cap = JSON.parse(await read('mobile/capacitor.config.json'));
  assert.match(cfg, new RegExp(`"authRedirect":"${cap.appId.replace(/\./g, '\\.')}://auth"`));
  await assert.rejects(read('mobile/www/js/admin.js'), 'admin page is not in the app');
});

test('sign-in comes back to the address the Android app listens on', async () => {
  const cap = JSON.parse(await read('mobile/capacitor.config.json'));
  const manifest = await read('mobile/android/app/src/main/AndroidManifest.xml');
  const strings = await read('mobile/android/app/src/main/res/values/strings.xml');
  assert.match(manifest, /<data android:scheme="@string\/custom_url_scheme" android:host="auth" \/>/);
  assert.match(strings, new RegExp(`<string name="custom_url_scheme">${cap.appId}</string>`));
  assert.match(await read('mobile/android/app/build.gradle'), new RegExp(`applicationId "${cap.appId}"`));
});

test('the app sells nothing: checkout, preview codes and Gmail are switched off in it', async () => {
  const shell = await read('mobile/shell/app-shell.js');
  assert.match(shell, /c\.pro\.checkout = null/);
  assert.match(shell, /c\.pro\.preview = false/);
  assert.match(shell, /c\.gmail = null/);
  const css = await read('mobile/shell/app.css');
  assert.match(css, /\.in-app \[data-view='plans'\]/);
});

test('the API answers the app’s own origins (CORS) and treats them as this site', async (t) => {
  const env = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', SUPABASE_SECRET_KEY: 's' };
  const fetchImpl = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return { ok: false, status: 401, json: async () => ({}) };
    throw new Error(String(url));
  };
  const app = createApp({ env, fetchImpl });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  for (const origin of ['https://localhost', 'capacitor://localhost']) {
    const pre = await fetch(base + '/api/account/delete', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), origin);
    assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);
    // Past the same-site check: the request now fails only because the token is bad.
    const r = await fetch(base + '/api/account/delete', { method: 'POST', headers: { Origin: origin, Authorization: 'Bearer bad', 'Content-Type': 'application/json' }, body: '{"confirm":"DELETE"}' });
    assert.equal(r.status, 401);
  }
  const evil = await fetch(base + '/api/account/delete', { method: 'POST', headers: { Origin: 'https://evil.example', Authorization: 'Bearer bad' }, body: '{}' });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  assert.equal((await fetch(base + '/', { headers: { Origin: 'https://localhost' } })).headers.get('access-control-allow-origin'), null, 'only the API');
});
