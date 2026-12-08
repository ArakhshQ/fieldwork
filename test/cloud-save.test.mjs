// Saving a student's work to their account (public/js/cloud-save.js), with a stand-in database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCloudSave, joinWork, forAccount, SAVED_KINDS } from '../public/js/cloud-save.js';
import { PRIVATE } from '../public/js/private-data.js';

function browser(entries = {}) {
  const m = new Map(Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), get: (k) => JSON.parse(m.get(k) ?? 'null'), clear: () => m.clear() };
}
function resumeFile(item = null) {
  const f = { item, get: async () => f.item, put: async (x) => void (f.item = x), clear: async () => void (f.item = null) };
  return f;
}
/** Just enough of supabase-js for the two tables, with the version trigger from 016. */
function account() {
  const tables = { saved_work: [], resume_files: [] };
  const db = {
    tables,
    down: false,
    writes: 0,
    from(name) {
      const q = { op: 'select', where: [], one: false };
      const rows = () => tables[name].filter((r) => q.where.every(([k, v]) => r[k] === v));
      const run = () => {
        if (db.down) return { data: null, error: { message: 'offline' } };
        if (q.op !== 'select') db.writes++;
        if (q.op === 'insert') {
          if (tables[name].some((r) => r.user_id === q.body.user_id && r.kind === q.body.kind)) return { data: null, error: { code: '23505' } };
          const row = { version: 1, ...structuredClone(q.body) };
          tables[name].push(row);
          return { data: [row], error: null };
        }
        if (q.op === 'update') {
          const hit = rows();
          for (const r of hit) Object.assign(r, structuredClone(q.body), { version: r.version + 1 });
          return { data: structuredClone(hit), error: null };
        }
        if (q.op === 'upsert') {
          tables[name] = tables[name].filter((r) => r.user_id !== q.body.user_id).concat(structuredClone(q.body));
          return { data: null, error: null };
        }
        if (q.op === 'delete') {
          const gone = new Set(rows());
          tables[name] = tables[name].filter((r) => !gone.has(r));
          return { data: null, error: null };
        }
        const data = structuredClone(rows());
        return { data: q.one ? data[0] || null : data, error: null };
      };
      const api = {
        select: () => api,
        eq: (k, v) => (q.where.push([k, v]), api),
        maybeSingle: () => ((q.one = true), api),
        then: (ok, bad) => Promise.resolve().then(run).then(ok, bad),
      };
      for (const op of ['insert', 'update', 'upsert', 'delete']) api[op] = (body) => ((q.op = op), (q.body = body), api);
      return api;
    },
    kind: (k, user = 'u1') => tables.saved_work.find((r) => r.kind === k && r.user_id === user)?.data,
  };
  return db;
}
async function device(t, db, { entries, file, user = 'u1' } = {}) {
  const storage = browser(entries);
  const files = resumeFile(file);
  const changes = [];
  const cloud = createCloudSave({ db, userId: user, files, storage, onChange: (k) => changes.push(...k) });
  t.after(() => cloud.stop());
  await cloud.start();
  return { storage, files, cloud, changes };
}
const PDF = { name: 'cv.pdf', type: 'application/pdf', size: 4, savedAt: '2026-12-01T10:00:00Z', bytes: new Uint8Array([37, 80, 0, 255]) };

test('work made before signing in moves to the account and comes back after signing out', async (t) => {
  const db = account();
  const a = await device(t, db, { entries: { 'fieldwork-resume': 'My résumé', 'fieldwork-assist': { app1: { email: 'Dear…', at: '2026-12-01' } } }, file: PDF });
  assert.equal(db.kind('resume'), 'My résumé');
  assert.deepEqual(await a.cloud.flush(), []);
  a.cloud.stop();
  const b = await device(t, db);
  assert.equal(b.storage.get('fieldwork-resume'), 'My résumé');
  assert.equal(b.storage.get('fieldwork-assist').app1.email, 'Dear…');
  assert.deepEqual([...b.files.item.bytes], [...PDF.bytes]);
  assert.ok(b.changes.includes('assist'));
});

test('clearing the browser after signing out never empties the account', async (t) => {
  const db = account();
  const a = await device(t, db, { entries: { 'fieldwork-coach': [{ role: 'user', content: 'hi' }] }, file: PDF });
  a.cloud.stop();
  a.storage.clear();
  await a.files.clear();
  await a.cloud.fileChanged();
  await a.cloud.nudge();
  assert.equal(db.kind('coach').length, 1);
  assert.equal(db.tables.resume_files.length, 1);
});

test('two devices editing at once keep both people’s changes', async (t) => {
  const db = account();
  const a = await device(t, db, { entries: { 'fieldwork-connections': [{ id: 'A1', name: 'Ana', savedAt: '2026-12-01' }] } });
  const b = await device(t, db);
  a.storage.setItem('fieldwork-connections', JSON.stringify([{ id: 'A2', savedAt: '2026-12-02' }, ...a.storage.get('fieldwork-connections')]));
  b.storage.setItem('fieldwork-connections', JSON.stringify([{ id: 'A1', name: 'Ana', savedAt: '2026-12-01', emailedAt: '2026-12-03' }]));
  assert.deepEqual(await a.cloud.flush(), []);
  assert.deepEqual(await b.cloud.flush(), []);
  const saved = db.kind('connections');
  assert.deepEqual(saved.map((x) => x.id).sort(), ['A1', 'A2']);
  assert.equal(saved.find((x) => x.id === 'A1').emailedAt, '2026-12-03');
  assert.deepEqual(b.storage.get('fieldwork-connections').map((x) => x.id).sort(), ['A1', 'A2']);
});

test('a deletion reaches the account and the other device', async (t) => {
  const db = account();
  const a = await device(t, db, { entries: { 'fieldwork-coach': [{ role: 'user', content: 'hi' }] }, file: PDF });
  const b = await device(t, db);
  a.storage.setItem('fieldwork-coach', '[]');
  a.files.item = null;
  await a.cloud.fileChanged(PDF.savedAt);
  await a.cloud.flush();
  assert.equal(db.kind('coach'), null);
  assert.equal(db.tables.resume_files.length, 0);
  await b.cloud.flush();
  assert.equal(b.storage.get('fieldwork-coach'), null);
  assert.equal(b.files.item, null);
});

test('a browser that lost its résumé file gets it back instead of deleting the saved one', async (t) => {
  const db = account();
  const a = await device(t, db, { file: PDF });
  a.files.item = null;
  await a.cloud.flush();
  assert.equal(a.files.item.name, 'cv.pdf');
});

test('offline or before the SQL file is run: nothing is lost and signing out names what is unsaved', async (t) => {
  const db = account();
  db.down = true;
  const a = await device(t, db, { entries: { 'fieldwork-resume': 'Mine' }, file: PDF });
  assert.deepEqual(await a.cloud.flush(), ['resume', 'file']);
  assert.equal(a.cloud.saved(), false);
  assert.equal(a.storage.get('fieldwork-resume'), 'Mine');
  db.down = false;
  assert.deepEqual(await a.cloud.flush(), []);
  assert.equal(a.cloud.saved(), true);
});

test('nothing is sent when nothing changed', async (t) => {
  const db = account();
  const a = await device(t, db, { entries: { 'fieldwork-resume': 'Mine' }, file: PDF });
  const before = db.writes;
  await a.cloud.flush();
  await a.cloud.nudge();
  assert.equal(db.writes, before);
});

test('Gmail thread IDs stay in the browser', async (t) => {
  const db = account();
  const a = await device(t, db, { entries: { 'fieldwork-assist': { x: { sentTo: 'a@b.edu', threadId: 'abc123', at: '1' } }, 'fieldwork-connections': [{ id: 'A1', threadId: 'abc123' }], 'fieldwork-outreach': { l: { to: 'p', threadId: 'abc123', at: '1' } } } });
  assert.ok(!JSON.stringify(db.tables).includes('abc123'));
  db.tables.saved_work.find((r) => r.kind === 'assist').data.x.note = 'from the phone';
  db.tables.saved_work.find((r) => r.kind === 'assist').version++;
  await a.cloud.flush();
  assert.deepEqual(a.storage.get('fieldwork-assist').x, { sentTo: 'a@b.edu', at: '1', note: 'from the phone', threadId: 'abc123' });
  assert.deepEqual(forAccount('resume', 'text'), 'text');
});

test('a guest’s résumé never replaces the one already in the account', () => {
  assert.equal(joinWork('resume', 'guest', 'account', false), 'account');
  assert.equal(joinWork('resume', 'edited', 'account', true), 'edited');
  assert.equal(joinWork('resume', '', 'account', true), 'account');
});

test('every saved kind is allowed by the database and cleared on sign-out', async () => {
  const sql = await readFile(new URL('../supabase/016_saved_work.sql', import.meta.url), 'utf8');
  for (const k of SAVED_KINDS) {
    assert.match(sql, new RegExp(`'${k}'`));
    assert.ok(PRIVATE.includes(`fieldwork-${k}`), k);
  }
  assert.equal((sql.match(/on delete cascade/g) || []).length, 2, 'deleting an account deletes both');
});
