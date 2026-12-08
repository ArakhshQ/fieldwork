// Signing out must leave nothing personal in the browser (public/privacy.html promises it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PRIVATE, PRIVATE_PREFIXES, KEPT, clearPrivateData, onlyInThisBrowser } from '../public/js/private-data.js';

const dir = new URL('../public/js/', import.meta.url);

function fakeStorage(entries = {}) {
  const m = new Map(Object.entries(entries));
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, removeItem: (k) => m.delete(k), keys: () => [...m.keys()] };
}
function withStorage(t, local, session = {}) {
  globalThis.localStorage = undefined;
  Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage(local), configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: fakeStorage(session), configurable: true, writable: true });
  t.after(() => {
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
  });
}

test('every key the site stores is on the private list or the kept list', async () => {
  const known = new Set([...PRIVATE, ...KEPT, ...PRIVATE_PREFIXES]);
  for (const f of (await readdir(dir)).filter((n) => n.endsWith('.js') && n !== 'private-data.js')) {
    const code = await readFile(new URL(f, dir), 'utf8');
    for (const [, key] of code.matchAll(/['"`](fieldwork-[a-z-]+:?)(?=['"`$])/g)) assert.ok(known.has(key), `${key} in ${f} is on neither list in private-data.js`);
  }
});

test('clearing removes personal data of every kind and leaves the rest', (t) => {
  withStorage(
    t,
    { ...Object.fromEntries(PRIVATE.map((k) => [k, 'x'])), ...Object.fromEntries(KEPT.map((k) => [k, 'x'])), 'fieldwork-ai-send:abc': 'no', 'fieldwork-voice-used:u1': '1', 'other-site-key': 'x' },
    { 'fieldwork-connect-ask': 'a professor' },
  );
  clearPrivateData();
  assert.deepEqual(localStorage.keys().sort(), [...KEPT, 'other-site-key'].sort());
  assert.deepEqual(sessionStorage.keys(), []);
});

test('the question before signing out names only what is really there', (t) => {
  withStorage(t, { 'fieldwork-connections': '[{"id":"A1"}]', 'fieldwork-coach': '[]', 'fieldwork-resume': '"My résumé"' });
  assert.deepEqual(onlyInThisBrowser(), ['your résumé text', 'people you saved in Connect']);
});

test('signing out, deleting a workspace and changing accounts all use the one list', async () => {
  const store = await readFile(new URL('store.js', dir), 'utf8');
  const body = (name) => store.slice(store.indexOf(`function ${name}(`)).split('\n}\n')[0];
  for (const name of ['signOut', 'deleteWorkspace', 'loadAccount']) assert.match(body(name), /clearPrivateData\(\)/, name);
});
