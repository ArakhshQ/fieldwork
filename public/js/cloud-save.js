// Saves a signed-in student's work to their account (supabase/016_saved_work.sql): résumé, coach
// chat, application drafts, sent emails, Connect people, Local Scout results and the résumé file.
//
// The tools keep writing to localStorage as before. This file compares each item with what was last
// saved, sends what changed, and brings down what another device changed. When both changed, the
// two are joined, so neither device's work is lost. What Gmail gives back (thread IDs) is never sent.

export const SAVED_KINDS = ['resume', 'outreach', 'employers', 'activity', 'assist', 'app-checks', 'coach', 'scout', 'connections', 'connect-last'];
const META = 'fieldwork-sync'; // what was last saved: { <kind>: { v: version, sig }, file: savedAt, removed: savedAt }
const keyOf = (kind) => `fieldwork-${kind}`;
const EVERY = 5000;

/** A short fingerprint of a string, to notice changes without keeping a second copy. */
export function fingerprint(s) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${s.length.toString(36)}`;
}

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isEmpty = (v) => v === null || v === undefined || v === '' || (typeof v === 'object' && !Object.keys(v).length);

/** The copy that goes to the account: no Gmail thread IDs. */
export function forAccount(kind, value) {
  const bare = (x) => {
    if (!isMap(x)) return x;
    const { threadId, ...rest } = x;
    return rest;
  };
  if (kind === 'connections' && Array.isArray(value)) return value.map(bare);
  if ((kind === 'assist' || kind === 'outreach') && isMap(value)) return Object.fromEntries(Object.entries(value).map(([id, x]) => [id, bare(x)]));
  return value;
}

/** Put this browser's own Gmail thread IDs back onto what came from the account. */
function withThreads(kind, value, local) {
  if (kind === 'connections' && Array.isArray(value) && Array.isArray(local)) {
    const mine = new Map(local.filter((x) => x?.threadId).map((x) => [x.id, x.threadId]));
    return value.map((x) => (mine.has(x?.id) ? { ...x, threadId: mine.get(x.id) } : x));
  }
  if ((kind === 'assist' || kind === 'outreach') && isMap(value) && isMap(local))
    return Object.fromEntries(Object.entries(value).map(([id, x]) => [id, local[id]?.threadId && isMap(x) ? { ...x, threadId: local[id].threadId } : x]));
  return value;
}

const latest = (x) => [x?.at, x?.savedAt, x?.emailedAt, x?.followedUpAt, x?.repliedAt].filter((d) => typeof d === 'string').sort().at(-1) || '';

/** Join two versions of the same item. `known`: this browser already had this account's copy. */
export function joinWork(kind, local, remote, known) {
  if (isEmpty(local)) return remote;
  if (isEmpty(remote)) return local;
  if (kind === 'activity' && Array.isArray(local) && Array.isArray(remote)) {
    const all = new Map([...remote, ...local].map((e) => [`${e?.k}|${e?.at}`, e]));
    return [...all.values()].sort((a, b) => String(a?.at).localeCompare(String(b?.at))).slice(-600);
  }
  if (kind === 'connections' && Array.isArray(local) && Array.isArray(remote)) {
    const theirs = new Map(remote.map((x) => [x?.id, x]));
    const joined = local.map((x) => (theirs.has(x?.id) && latest(theirs.get(x.id)) > latest(x) ? theirs.get(x.id) : x));
    const mine = new Set(local.map((x) => x?.id));
    return [...joined, ...remote.filter((x) => !mine.has(x?.id))].slice(0, 100);
  }
  if (['outreach', 'assist', 'employers', 'app-checks'].includes(kind) && isMap(local) && isMap(remote)) {
    const out = { ...remote };
    for (const [id, x] of Object.entries(local)) if (!out[id] || latest(x) >= latest(out[id])) out[id] = x;
    return out;
  }
  if (kind === 'scout') return latest(local) >= latest(remote) ? local : remote;
  // One text or one chat can't be joined. Newly signed in: the account's copy. Otherwise: this one, just edited.
  return known ? local : remote;
}

/**
 * @param files { get(), put(item), clear() } for the résumé file in this browser (get must throw when it can’t tell)
 * @param onChange called with the kinds that changed here because of another device
 */
export function createCloudSave({ db, userId, files, onChange = () => {}, storage = globalThis.localStorage }) {
  let ready = false; // the tables exist and the account's copy has been read once
  let stopped = false;
  let running = null;
  let timer = 0;
  let checkedAt = 0;
  let busy = false;
  const seen = new Map(); // kind -> the raw text last compared, so unchanged items cost nothing

  const raw = (kind) => storage.getItem(keyOf(kind)) ?? '';
  const parse = (text) => {
    try {
      return text ? JSON.parse(text) : null;
    } catch {
      return null;
    }
  };
  const meta = () => parse(storage.getItem(META)) || {};
  const setMeta = (patch) => storage.setItem(META, JSON.stringify({ ...meta(), ...patch }));
  const changedHere = (kind) => {
    const text = raw(kind);
    const m = meta()[kind];
    if (!m) return !isEmpty(parse(text));
    const last = seen.get(kind);
    if (last && last.text === text && last.sig === m.sig) return false;
    const sig = fingerprint(text);
    if (sig !== m.sig) return true;
    seen.set(kind, { text, sig });
    return false;
  };
  const remember = (kind, text, v) => setMeta({ [kind]: { v, sig: fingerprint(text) } });

  /** Write the account's copy here. False when the browser refuses (storage full). */
  function bringDown(kind, data, v) {
    const before = raw(kind);
    const text = isEmpty(data) ? '' : JSON.stringify(withThreads(kind, data, parse(before)));
    try {
      if (text) storage.setItem(keyOf(kind), text);
      else storage.removeItem(keyOf(kind));
      remember(kind, text, v);
    } catch {
      return false;
    }
    return text !== before;
  }

  async function fetchRow(kind) {
    const { data, error } = await db.from('saved_work').select('kind,data,version').eq('user_id', userId).eq('kind', kind).maybeSingle();
    if (error) throw error;
    return data;
  }

  /** Send one item up. If another device got there first, join the two and try again. */
  async function sendUp(kind, changed) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (stopped) return;
      const text = raw(kind);
      const known = meta()[kind]?.v;
      // Postgres can't store the null character inside JSON text.
      const value = parse(text.replaceAll('\\u0000', ''));
      const data = isEmpty(value) ? null : forAccount(kind, value);
      const table = db.from('saved_work');
      const { data: rows, error } = known
        ? await table.update({ data }).eq('user_id', userId).eq('kind', kind).eq('version', known).select('version')
        : await table.insert({ user_id: userId, kind, data }).select('version');
      if (stopped) return;
      if (error && error.code !== '23505') throw error; // 23505: the row is already there
      if (!error && rows?.length) return remember(kind, text, rows[0].version);
      const row = await fetchRow(kind);
      if (stopped) return;
      if (!row) {
        const { [kind]: gone, ...rest } = meta();
        storage.setItem(META, JSON.stringify(rest));
        continue;
      }
      const joined = joinWork(kind, parse(raw(kind)), row.data, !!known);
      if (bringDown(kind, joined, row.version)) changed.add(kind);
      if (JSON.stringify(forAccount(kind, joined)) === JSON.stringify(row.data)) return;
      setMeta({ [kind]: { v: row.version, sig: '' } }); // joined, still to be sent
    }
    throw new Error(`Could not save ${kind}`);
  }

  async function syncFile() {
    const { data: there, error } = await db.from('resume_files').select('name,type,size,saved_at').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    const here = await files.get();
    const base = meta().file || '';
    if (stopped) return;
    if (here && there && here.savedAt === there.saved_at) return setMeta({ file: here.savedAt });
    // Only a click on Remove deletes the saved file: a browser that lost its copy gets it back.
    const removedHere = !here && there && meta().removed === there.saved_at;
    const removedThere = here && !there && base === here.savedAt;
    if (removedHere) {
      const r = await db.from('resume_files').delete().eq('user_id', userId);
      if (r.error) throw r.error;
      if (!stopped) setMeta({ file: '', removed: '' });
    } else if (removedThere) {
      await files.clear();
      setMeta({ file: '' });
    } else if (here && (!there || here.savedAt > there.saved_at)) {
      const r = await db.from('resume_files').upsert({ user_id: userId, name: here.name, type: here.type, size: here.size, saved_at: here.savedAt, data: toBase64(here.bytes) });
      if (r.error) throw r.error;
      if (!stopped) setMeta({ file: here.savedAt });
    } else if (there) {
      const r = await db.from('resume_files').select('data').eq('user_id', userId).maybeSingle();
      if (r.error) throw r.error;
      if (stopped || !r.data) return;
      await files.put({ name: there.name, type: there.type, size: there.size, savedAt: there.saved_at, bytes: fromBase64(r.data.data) });
      setMeta({ file: there.saved_at });
    }
  }

  /** Compare with the account both ways. Resolves true when everything here is saved there. */
  async function full() {
    const changed = new Set();
    let ok = true;
    const { data: rows, error } = await db.from('saved_work').select('kind,version').eq('user_id', userId);
    if (error) throw error;
    if (stopped) return false;
    ready = true;
    checkedAt = Date.now();
    const there = new Map(rows.map((r) => [r.kind, r.version]));
    for (const kind of SAVED_KINDS) {
      if (stopped) return false;
      try {
        const m = meta()[kind];
        const newer = there.has(kind) && there.get(kind) !== m?.v;
        if (newer && !changedHere(kind)) {
          const row = await fetchRow(kind);
          if (stopped) return false;
          if (row && changedHere(kind)) await sendUp(kind, changed); // edited while we were asking
          else if (row && bringDown(kind, row.data, row.version)) changed.add(kind);
        } else if (changedHere(kind)) await sendUp(kind, changed);
      } catch (e) {
        ok = false;
        console.warn('Not saved to the account:', kind, e?.message || e);
      }
    }
    await syncFile().catch((e) => {
      ok = false;
      console.warn('Résumé file not saved to the account:', e?.message || e);
    });
    if (changed.size && !stopped) onChange([...changed]);
    return ok;
  }

  async function sendChanges() {
    const changed = new Set();
    for (const kind of SAVED_KINDS) if (!stopped && changedHere(kind)) await sendUp(kind, changed);
    if (changed.size && !stopped) onChange([...changed]);
    return true;
  }

  // One at a time: a second request waits for the first.
  function queue(fn) {
    const run = (running || Promise.resolve()).then(() => (stopped ? false : fn())).catch((e) => {
      console.warn('Saving to the account failed:', e?.message || e);
      return false;
    });
    running = run;
    return run;
  }

  return {
    /** Read the account's copy, join it with this browser's, then keep saving. */
    async start() {
      const ok = await queue(full);
      if (stopped) return ok;
      const tick = () => {
        if (!ready || busy) return;
        if (SAVED_KINDS.some(changedHere)) {
          busy = true;
          queue(sendChanges).finally(() => (busy = false));
        }
      };
      timer = setInterval(tick, EVERY);
      timer.unref?.();
      return ok;
    },
    /** Send what's waiting now, without reading the rest (the tab is being left). */
    nudge: () => ready && queue(sendChanges),
    /** Look for changes from other devices, at most once a minute. */
    refresh: () => Date.now() - checkedAt > 60000 && queue(full),
    /** The résumé file changed here. `removed`: the savedAt of a file the student removed. */
    fileChanged(removed) {
      if (removed) setMeta({ removed });
      return ready && queue(() => syncFile().then(() => true));
    },
    /** Save everything now. Resolves the kinds that could not be saved ('file' for the résumé file). */
    async flush(ms = 10000) {
      await Promise.race([queue(full), new Promise((r) => setTimeout(r, ms, false))]);
      const left = SAVED_KINDS.filter(changedHere);
      const file = await files.get().catch(() => null);
      if (file && meta().file !== file.savedAt) left.push('file');
      return left;
    },
    /** Nothing here is waiting to be saved. */
    saved: () => ready && !SAVED_KINDS.some(changedHere),
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
