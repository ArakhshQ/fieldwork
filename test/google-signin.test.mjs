// Google's own sign-in button: where it's used, and that everything else keeps the older way in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp, googleButtonOrigin } from '../server.mjs';
import { initGmail } from '../public/js/gmail.js';
import { makeNonce, ownGoogleButton, renderGoogleButton } from '../public/js/google-signin.js';

const id = '1234-abc.apps.googleusercontent.com';
const SITE = 'https://internium.app';

test('the server offers Google’s button only with a client ID and a public https address', async (t) => {
  assert.equal(googleButtonOrigin({ GOOGLE_CLIENT_ID: id, SITE_URL: `${SITE}/` }), SITE);
  assert.equal(googleButtonOrigin({ SITE_URL: SITE }), '');
  assert.equal(googleButtonOrigin({ GOOGLE_CLIENT_ID: id }), '');
  assert.equal(googleButtonOrigin({ GOOGLE_CLIENT_ID: id, SITE_URL: 'http://internium.app' }), '');

  const accounts = async (google) => {
    const app = createApp({
      env: { SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', GOOGLE_CLIENT_ID: id, SITE_URL: SITE },
      fetchImpl: async () => new Response(JSON.stringify({ external: { email: true, google } }), { headers: { 'Content-Type': 'application/json' } }),
    });
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    t.after(() => new Promise((r) => app.close(r)));
    return (await fetch(`http://127.0.0.1:${app.address().port}/api/config`).then((r) => r.json())).accounts;
  };
  assert.equal((await accounts(true)).googleOrigin, SITE);
  assert.equal('googleOrigin' in (await accounts(false)), false, 'Google sign-in is off in Supabase');
});

test('the phone app and other addresses keep the older Google sign-in', () => {
  const on = { googleOrigin: SITE, origin: SITE, app: false, ready: true };
  assert.equal(ownGoogleButton(on), true);
  assert.equal(ownGoogleButton({ ...on, app: true }), false);
  assert.equal(ownGoogleButton({ ...on, origin: 'http://localhost:3000' }), false);
  assert.equal(ownGoogleButton({ ...on, googleOrigin: '' }), false);
  assert.equal(ownGoogleButton({ ...on, ready: false }), false);
});

test('Google gets the hashed nonce and the caller gets the token with the original', async (t) => {
  const a = await makeNonce();
  assert.equal(a.hashed, createHash('sha256').update(a.raw).digest('hex'));
  assert.notEqual(a.raw, (await makeNonce()).raw);

  let setup;
  let drawn;
  const google = { accounts: { oauth2: {}, id: { initialize: (o) => (setup = o), renderButton: (_slot, o) => (drawn = o) } } };
  globalThis.window = { google };
  t.after(() => delete globalThis.window);
  initGmail({ clientId: id });
  const slot = { isConnected: true, clientWidth: 524, replaceChildren() {} };
  const got = [];
  await renderGoogleButton(slot, (...args) => got.push(args));
  assert.equal(setup.client_id, id);
  assert.equal(drawn.width, 400, 'Google’s widest button');
  setup.callback({ credential: 'id-token' });
  setup.callback({});
  assert.equal(got.length, 1);
  assert.equal(got[0][0], 'id-token');
  assert.equal(setup.nonce, createHash('sha256').update(got[0][1]).digest('hex'));

  delete google.accounts.id;
  await assert.rejects(renderGoogleButton(slot, () => {}), /isn’t available/);
});
