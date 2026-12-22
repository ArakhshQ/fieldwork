// The student's workspace: profile, saved opportunities and applications.
//
// Signed out: everything lives in this browser's localStorage (same keys as the
// original beta, so nobody loses data in the upgrade).
// Signed in: Supabase is the source of truth and localStorage is a cache. On the
// first sign-in, anything saved in this browser is moved into the account. The résumé, chats, drafts
// and results are saved to the account by cloud-save.js.

import { clearPrivateData } from './private-data.js';
import { clearResumeFile, readResumeFile, putResumeFile } from './resume-file.js';
import { createCloudSave, SAVED_KINDS } from './cloud-save.js';
import { noteTool } from './visit.js';

const KEYS = {
  profile: 'fieldwork-profile',
  saved: 'fieldwork-live-saved',
  applications: 'fieldwork-applications',
  owner: 'fieldwork-owner',
};
export const STAGES = ['Saved', 'Preparing', 'Applied', 'Interview', 'Offer', 'Closed'];
export const LIMIT = 200;
export const PHOTO_MAX = 90000;
const PHOTO = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;
const PROFILE_FIELDS = ['name', 'school', 'major', 'level', 'city', 'state', 'radius', 'interests', 'available', 'work'];

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
const isUrl = (v) => typeof v === 'string' && /^https?:\/\//.test(v);

function cleanProfile(p) {
  const out = {};
  if (!p || typeof p !== 'object' || Array.isArray(p)) return out;
  for (const k of PROFILE_FIELDS) if (typeof p[k] === 'string' && p[k]) out[k] = p[k];
  if (typeof p.radius === 'number') out.radius = String(p.radius);
  // The first beta stored one free-text location; keep it as the city.
  if (!out.city && typeof p.location === 'string' && p.location) out.city = p.location.slice(0, 80);
  // The profile photo is a small square JPEG made on this device (see photo.js).
  if (typeof p.photo === 'string' && PHOTO.test(p.photo) && p.photo.length <= PHOTO_MAX) out.photo = p.photo;
  return out;
}

const state = {
  profile: cleanProfile(read(KEYS.profile, {})),
  saved: (Array.isArray(read(KEYS.saved, [])) ? read(KEYS.saved, []) : [])
    .filter((r) => r && typeof r.id === 'string' && isUrl(r.url))
    .slice(0, LIMIT),
  applications: (Array.isArray(read(KEYS.applications, [])) ? read(KEYS.applications, []) : [])
    .filter((a) => a && typeof a.id === 'string' && typeof a.title === 'string')
    .map((a) => ({ ...a, status: STAGES.includes(a.status) ? a.status : 'Saved' }))
    .slice(0, LIMIT),
  user: null,
  accounts: false,
  // Google sign-in is switched on in Supabase.
  google: false,
  // The student's school, when it has an Internium plan: { id, name, role, active, endsOn }.
  school: null,
  // A school the student can join with its access code: { id, name, wrongCode?, locked?, full? }.
  schoolInvite: null,
};

const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);
let onError = () => {};
export const onSyncError = (fn) => (onError = fn);

function emit() {
  write(KEYS.profile, state.profile);
  write(KEYS.saved, state.saved);
  write(KEYS.applications, state.applications);
  for (const fn of listeners) fn(state);
}

export const getState = () => state;

// Kept here and, when signed in, in the account. AI reads it only in a Pro request the student starts.
const RESUME_KEY = 'fieldwork-resume';
const OUTREACH_KEY = 'fieldwork-outreach';
export const getResume = () => read(RESUME_KEY, '') || '';
export const setResume = (text) => write(RESUME_KEY, String(text || '').slice(0, 6000));
/** Emails a student said they sent, by lab id, so follow-ups can build on them. */
export const getOutreach = (id) => read(OUTREACH_KEY, {})[id] || null;
export function setOutreach(id, entry) {
  schoolTrack('email_sent');
  logActivity('outreach');
  const all = read(OUTREACH_KEY, {});
  all[id] = { ...entry, at: new Date().toISOString() };
  const ids = Object.keys(all).sort((a, b) => (all[b].at || '').localeCompare(all[a].at || ''));
  for (const old of ids.slice(LIMIT)) delete all[old];
  write(OUTREACH_KEY, all);
}
/** Every email the student sent through Internium, newest first. */
export const allOutreach = () => Object.values(read(OUTREACH_KEY, {}));
/** Record (or undo) a professor's reply without changing when the email was sent. */
export function markReplied(id, replied = true) {
  const all = read(OUTREACH_KEY, {});
  if (!all[id]) return;
  if (replied) {
    all[id].repliedAt = new Date().toISOString();
    schoolTrack('reply');
    logActivity('reply');
  } else delete all[id].repliedAt;
  write(OUTREACH_KEY, all);
}
/** The signed-in student's session token, for Pro requests. */
export async function accessToken() {
  if (!db || !state.user) return '';
  const { data } = await db.auth.getSession();
  return data.session?.access_token || '';
}
export const isSaved = (id) => state.saved.some((s) => s.id === id);

// ---- School activity ----------------------------------------------------------
// Students at a school with a plan add to their school's anonymous totals. Only
// counts and employer names are sent; the school never sees who did what.
const EMPLOYER_KEY = 'fieldwork-employers';
const counting = () => !!(db && state.user && state.school?.active && state.school.role === 'student');
export function schoolTrack(kind) {
  if (counting()) db.rpc('school_track', { p_kind: kind }).then(() => {}, () => {});
}
/** "Boston, MA" -> { city: 'Boston', state: 'MA' } */
export function splitPlace(text) {
  const m = String(text || '').match(/([A-Za-z .'-]{2,60}),\s*([A-Z]{2})\b/);
  return m ? { city: m[1].trim(), state: m[2] } : { city: '', state: '' };
}
/** Note a local employer a student found, saved or applied to. */
export function schoolEmployer(r, kind) {
  const employer = String(r?.employer || r?.company || '').trim();
  if (!counting() || employer.length < 2 || r?.remote) return;
  const { city, state: st } = splitPlace(r.location);
  db.rpc('school_track_employer', { p_employer: employer, p_city: city, p_state: st, p_kind: kind }).then(() => {}, () => {});
}
function rememberEmployer(r) {
  const employer = r?.employer || r?.company;
  if (!employer) return;
  const all = read(EMPLOYER_KEY, {});
  all[r.id] = { employer, location: r.location || '', remote: !!r.remote };
  const ids = Object.keys(all);
  for (const old of ids.slice(0, Math.max(0, ids.length - LIMIT))) delete all[old];
  write(EMPLOYER_KEY, all);
}
/** Join the student's school with its access code. Returns the school, or the reason it didn't work. */
export async function joinSchool(code) {
  if (!db || !state.user) throw new Error('Sign in first.');
  const { data, error } = await db.rpc('join_my_school', { p_code: String(code || '').slice(0, 40) });
  if (error) throw new Error('Couldn’t check the code. Try again.');
  if (data?.role) {
    state.school = data;
    state.schoolInvite = null;
    emit();
    schoolTrack('visit');
  } else if (data) {
    state.schoolInvite = data;
    emit();
  }
  return data;
}
// ---- Activity log and roadmap ------------------------------------------------------
// A short log of steps taken (on this device), so the roadmap can count what a
// student did during each part of the year.
const ACTIVITY_KEY = 'fieldwork-activity';
const ROADMAP_KEY = 'fieldwork-roadmap';
const LAST_ACCOUNT = 'fieldwork-last-account';
export function logActivity(kind) {
  const log = read(ACTIVITY_KEY, []);
  log.push({ k: kind, at: new Date().toISOString() });
  write(ACTIVITY_KEY, log.slice(-600));
}
/** How many times each kind of step happened since `since` (YYYY-MM-DD). */
export function activitySince(since = '') {
  const out = {};
  for (const e of read(ACTIVITY_KEY, [])) if (!since || e.at.slice(0, 10) >= since) out[e.k] = (out[e.k] || 0) + 1;
  return out;
}
export const getRoadmap = () => read(ROADMAP_KEY, null);
/** Save the roadmap here and, when signed in, to the account. */
export function setRoadmap(roadmap) {
  const first = !read(ROADMAP_KEY, null);
  write(ROADMAP_KEY, roadmap);
  if (roadmap && first) schoolTrack('roadmap');
  if (db && state.user) {
    const q = roadmap
      ? db.from('roadmaps').upsert({ user_id: state.user.id, data: roadmap, updated_at: new Date().toISOString() })
      : db.from('roadmaps').delete().eq('user_id', state.user.id);
    q.then(() => {}, () => {});
  }
  emit();
}
/** A step was ticked off by hand. */
export function markStep(stepId, isDone) {
  const r = read(ROADMAP_KEY, null);
  if (!r) return;
  r.done = r.done || {};
  if (isDone) {
    r.done[stepId] = new Date().toISOString();
    schoolTrack('plan_step');
  } else delete r.done[stepId];
  setRoadmap(r);
}

// ---- Messages from the school ------------------------------------------------------
export async function myNudges() {
  if (!counting()) return [];
  const { data } = await db.rpc('my_nudges').then((x) => x, () => ({ data: [] }));
  return Array.isArray(data) ? data : [];
}
export function markNudge(id, action) {
  if (db && state.user) db.rpc('nudge_mark', { p_nudge: id, p_action: action }).then(() => {}, () => {});
}

/** The database client, for the campus board (null when accounts are off). */
export const getDb = () => db;

// ---- Cloud ---------------------------------------------------------------
let db = null;
let work = null; // saves résumé, chats, drafts and results to the account (cloud-save.js)

async function saveWork(user) {
  work?.stop();
  work = createCloudSave({
    db,
    userId: user.id,
    files: { get: readResumeFile, put: putResumeFile, clear: clearResumeFile },
    // Something came from another device: redraw the pages that show it.
    onChange: (kinds) => {
      emit();
      window.dispatchEvent(new CustomEvent('fieldwork:synced', { detail: kinds }));
    },
  });
  await work.start();
}
window.addEventListener('fieldwork:resume-file', (e) => work?.fileChanged(e.detail?.removed));
document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? work?.nudge() : work?.refresh()));
/** Save everything now. Resolves what couldn't be saved: [] when the account has it all. */
export const saveEverything = async () => (work ? work.flush() : [...SAVED_KINDS, 'file']);

async function cloud(label, run) {
  if (!db || !state.user) return;
  try {
    const { error } = await run();
    if (error) throw error;
  } catch (e) {
    console.warn('Sync failed:', label, e);
    onError(
      /Limit of/.test(e?.message || '')
        ? `You've reached the limit of ${LIMIT} items. Remove a few to add more.`
        : 'Not synced. Your change is kept on this device; check your connection.',
    );
  }
}

const savedRow = (r) => {
  const { id, url, title, savedAt, ...data } = r;
  return { id, url, title: (title || url).slice(0, 300), data, saved_at: savedAt || new Date().toISOString() };
};
const fromSavedRow = (row) => ({ ...row.data, id: row.id, url: row.url, title: row.title, savedAt: row.saved_at });
const appRow = (a) => ({
  id: a.id,
  title: a.title.slice(0, 300),
  url: isUrl(a.url) ? a.url : null,
  status: a.status,
  deadline: a.deadline || null,
  notes: a.notes || null,
});
const fromAppRow = (row) => ({
  id: row.id,
  title: row.title,
  url: row.url || '',
  status: row.status,
  deadline: row.deadline || '',
  notes: row.notes || '',
});
const profileRow = (p, id) => ({
  id,
  name: p.name || null,
  school: p.school || null,
  major: p.major || null,
  level: p.level || null,
  city: p.city || null,
  state: p.state || null,
  radius_miles: p.radius ? Number(p.radius) : null,
  interests: p.interests || null,
  available: p.available || null,
  work: p.work || null,
  photo: p.photo || null,
});
// Before supabase/012_profile_photo.sql is run there's no photo column; save the rest anyway.
const upsertProfile = async (p, id) => {
  const r = await db.from('profiles').upsert(profileRow(p, id));
  if (r.error && /photo/.test(r.error.message || '')) {
    const { photo, ...rest } = profileRow(p, id);
    return db.from('profiles').upsert(rest);
  }
  return r;
};
const fromProfileRow = (row) =>
  cleanProfile({ ...row, radius: row.radius_miles ? String(row.radius_miles) : '' });

/** Pull the account's data and fold in anything saved anonymously in this browser. */
async function loadAccount(user) {
  const owner = read(KEYS.owner, null);
  // Someone else used this browser and their session ended without signing out: their résumé, chats
  // and drafts aren't this student's to see.
  const last = read(LAST_ACCOUNT, owner);
  if (last && last !== user.id) {
    clearPrivateData();
    await clearResumeFile();
  }
  // Local data from a different account must never be uploaded into this one.
  const localIsMine = owner === null || owner === user.id;
  const local = localIsMine
    ? { profile: state.profile, saved: state.saved, applications: state.applications }
    : { profile: {}, saved: [], applications: [] };

  const [p, s, a] = await Promise.all([
    db.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    db.from('saved_opportunities').select('*').order('saved_at', { ascending: false }).limit(LIMIT),
    db.from('applications').select('*').order('created_at', { ascending: false }).limit(LIMIT),
  ]);
  if (p.error || s.error || a.error) throw p.error || s.error || a.error;

  const remoteSaved = s.data.map(fromSavedRow);
  const remoteApps = a.data.map(fromAppRow);
  const newSaved = local.saved.filter((r) => !remoteSaved.some((x) => x.id === r.id));
  const newApps = local.applications.filter((r) => !remoteApps.some((x) => x.id === r.id));
  const remoteProfile = p.data ? fromProfileRow(p.data) : {};
  const profile = Object.keys(remoteProfile).length ? remoteProfile : local.profile;

  if (newSaved.length)
    await db.from('saved_opportunities').upsert(newSaved.slice(0, LIMIT - remoteSaved.length).map(savedRow));
  if (newApps.length)
    await db.from('applications').upsert(newApps.slice(0, LIMIT - remoteApps.length).map(appRow));
  if (!p.data && Object.keys(profile).length) await upsertProfile(profile, user.id);

  state.saved = [...newSaved, ...remoteSaved].slice(0, LIMIT);
  state.applications = [...newApps, ...remoteApps].slice(0, LIMIT);
  state.profile = profile;
  write(KEYS.owner, user.id);
  write(LAST_ACCOUNT, user.id);
  // In the background: a slow connection shouldn't hold up the rest.
  saveWork(user);
  // The roadmap: the account's copy wins; a roadmap made before signing in moves up.
  const remoteRoadmap = await db.from('roadmaps').select('data').eq('user_id', user.id).maybeSingle().then((r) => (r.error ? undefined : (r.data?.data ?? null)), () => undefined);
  if (remoteRoadmap) write(ROADMAP_KEY, remoteRoadmap);
  else if (remoteRoadmap === null && read(ROADMAP_KEY, null)) db.from('roadmaps').upsert({ user_id: user.id, data: read(ROADMAP_KEY, null) }).then(() => {}, () => {});
  // A school plan, if this student's school has one (joins by email domain).
  const school = await db.rpc('join_my_school').then((r) => r.data, () => null);
  state.school = school && school.role ? school : null;
  state.schoolInvite = school && !school.role && (school.needsCode || school.full) ? school : null;
  if (counting()) {
    const day = new Date().toISOString().slice(0, 10);
    if (read('fieldwork-school-visit', '') !== day) {
      write('fieldwork-school-visit', day);
      schoolTrack('visit');
    }
  }
  return newSaved.length + newApps.length;
}

/** Wire up accounts. Returns the Supabase client, or null when accounts are off. */
// Until the page has asked who is signed in, nobody knows whether accounts are on. Someone who taps
// "Start free trial" on another page arrives before that, and must wait a moment, not be turned away.
let settled = false;
let settle;
const settling = new Promise((r) => (settle = r));
export const accountsSettled = () => settled;
/** Resolves once sign-in is ready (or, at worst, after `ms`). */
export const whenAccountsSettle = (ms = 12000) => (settled ? Promise.resolve() : Promise.race([settling, new Promise((r) => setTimeout(r, ms))]));

export async function initAccounts(config, options) {
  try {
    return await openAccounts(config, options);
  } finally {
    settled = true;
    settle();
  }
}

async function openAccounts(config, { onMoved } = {}) {
  if (!config?.url || !config?.key || !window.supabase?.createClient) {
    emit();
    return null;
  }
  db = window.supabase.createClient(config.url, config.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
  });
  state.accounts = true;
  state.google = !!config.google;
  state.googleOrigin = config.googleOrigin || '';
  // Email and password accounts are on unless the Supabase project switched the email provider off.
  state.emailAccounts = config.email !== false;

  let first = true;
  const handle = async (session) => {
    const user = session?.user || null;
    if (!first && user?.id === state.user?.id) return;
    first = false;
    state.user = user;
    if (!user) (state.school = null), (state.schoolInvite = null), work?.stop();
    if (!user && read(KEYS.owner, null)) {
      // A cached copy of an account whose session has ended: don't show it to
      // whoever is using this browser now.
      state.profile = {};
      state.saved = [];
      state.applications = [];
      // Their account has everything: leave nothing behind. Otherwise it waits for them to sign in again.
      if (work?.saved()) clearPrivateData();
      else localStorage.removeItem(KEYS.owner);
    }
    if (user) {
      try {
        const moved = await loadAccount(user);
        if (moved && onMoved) onMoved(moved);
      } catch (e) {
        console.warn('Could not load account', e);
        onError('Signed in, but your saved data could not load. Refresh to try again.');
      }
    }
    emit();
  };
  const { data } = await db.auth.getSession();
  await handle(data.session);
  db.auth.onAuthStateChange((event, session) => {
    // Opened the reset link from the email instead of typing the code: ask for the new password.
    if (event === 'PASSWORD_RECOVERY') setTimeout(() => window.dispatchEvent(new CustomEvent('fieldwork:password-recovery')), 0);
    // Supabase recommends not awaiting inside this callback.
    setTimeout(() => handle(session), 0);
  });
  // In the phone app, sign-in finishes in the phone's browser and comes back through the app's
  // own address with the session in the link (mobile/shell/app-shell.js).
  if (window.FieldworkApp) {
    window.addEventListener('fieldwork:auth-url', (e) => finishAppSignIn(e.detail));
    if (window.FieldworkApp.pendingAuthUrl) finishAppSignIn(window.FieldworkApp.pendingAuthUrl);
  }
  return db;
}

async function finishAppSignIn(url) {
  if (!db || !url) return;
  window.FieldworkApp.pendingAuthUrl = '';
  const params = new URLSearchParams(String(url).split('#')[1] || String(url).split('?')[1] || '');
  const problem = params.get('error_description') || params.get('error');
  if (problem) return onError(`Sign-in didn’t finish: ${problem.replace(/\+/g, ' ')}`);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) return;
  const { error } = await db.auth.setSession({ access_token, refresh_token });
  if (error) onError('Sign-in didn’t finish. Try again.');
}

/** Where sign-in comes back to: this page on the web, the app's own address in the app. */
const returnTo = () => window.FieldworkApp?.authRedirect || location.origin + '/';

/** Sign in with a Google account. The page goes to Google and comes back signed in. */
export async function signInWithGoogle() {
  if (!db) throw new Error('Accounts are not available yet.');
  if (window.FieldworkApp) {
    // Google doesn't allow its sign-in page inside apps, so it opens in the phone's browser.
    const { data, error } = await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnTo(), skipBrowserRedirect: true } });
    if (error) throw error;
    await window.FieldworkApp.openAuth(data.url);
    return;
  }
  const { error } = await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnTo() } });
  if (error) throw error;
}

/** Finish signing in with the ID token from Google's own button (google-signin.js). No page change. */
export async function signInWithGoogleToken(token, nonce) {
  if (!db) throw new Error('Accounts are not available yet.');
  const { error } = await db.auth.signInWithIdToken({ provider: 'google', token, nonce });
  if (error) throw error;
}

// ---- Email and password accounts --------------------------------------------------------
// Supabase emails a code (and a link) for confirming a new account and for resetting a
// password. Typing the code works the same on the web and in the phone app, so the app never has
// to catch a link.
const needDb = () => {
  if (!db) throw new Error('Accounts are not available yet.');
};

/** Create an account. Resolves { signedIn } (true when this project doesn't ask for confirmation). */
export async function signUpWithEmail(email, password) {
  needDb();
  const { data, error } = await db.auth.signUp({ email, password, options: { emailRedirectTo: returnTo() } });
  if (error) throw error;
  // Supabase hides whether an address is taken: an existing account comes back with no identities.
  if (data.user && Array.isArray(data.user.identities) && !data.user.identities.length)
    throw Object.assign(new Error('There’s already an account with this email. Sign in, or reset your password.'), { code: 'user_exists' });
  return { signedIn: !!data.session };
}

export async function signInWithEmail(email, password) {
  needDb();
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

/** Check the emailed code (6 to 10 digits, whatever Supabase is set to): kind is 'signup' (confirm the email) or 'recovery' (reset the password). */
export async function verifyEmailCode(email, code, kind) {
  needDb();
  const { error } = await db.auth.verifyOtp({ email, token: code, type: kind });
  if (error) throw error;
}

export async function resendSignupCode(email) {
  needDb();
  const { error } = await db.auth.resend({ type: 'signup', email, options: { emailRedirectTo: returnTo() } });
  if (error) throw error;
}

export async function sendPasswordReset(email) {
  needDb();
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: returnTo() });
  if (error) throw error;
}

/**
 * Set a new password for the signed-in account. If the project asks for a fresh code first
 * ("secure password change"), the first call emails one and rejects with code 'reauth';
 * call again with that code as the nonce.
 */
export async function setPassword(password, nonce) {
  needDb();
  const { error } = await db.auth.updateUser(nonce ? { password, nonce } : { password });
  if (!error) return;
  if (!nonce && /reauthenticat/i.test(error.message || '')) {
    const r = await db.auth.reauthenticate();
    if (r.error) throw r.error;
    throw Object.assign(new Error('We emailed you a code to confirm it’s you.'), { code: 'reauth' });
  }
  throw error;
}

export async function signOut({ local = false } = {}) {
  work?.stop(); // first, so clearing this browser never reaches the account
  work = null;
  if (db) await db.auth.signOut(local ? { scope: 'local' } : undefined).catch(() => {});
  // The data lives in the account now; don't leave a copy on a shared computer.
  state.user = null;
  state.school = null;
  state.schoolInvite = null;
  state.profile = {};
  state.saved = [];
  state.applications = [];
  emit();
  clearPrivateData();
  // Supabase keeps its session when it can't reach the server; signing out has to work offline too.
  for (const k of Object.keys(localStorage)) if (k.startsWith('sb-') && k.includes('-auth-token')) localStorage.removeItem(k);
  await clearResumeFile();
}

// ---- Mutations -----------------------------------------------------------
export function toggleSave(r) {
  if (isSaved(r.id)) {
    state.saved = state.saved.filter((s) => s.id !== r.id);
    emit();
    cloud('unsave', () => db.from('saved_opportunities').delete().eq('id', r.id));
    return false;
  }
  if (state.saved.length >= LIMIT) {
    onError(`You can save up to ${LIMIT} opportunities. Remove a few to add more.`);
    return false;
  }
  const item = { ...r, savedAt: new Date().toISOString() };
  state.saved = [item, ...state.saved];
  noteTool('Saved an opportunity');
  schoolTrack('saved');
  if (/research|lab/i.test(r.kind || '')) logActivity('saved_research');
  if (r.kind === 'Internship' || r.employer) schoolEmployer(r, 'saved');
  emit();
  cloud('save', () => db.from('saved_opportunities').upsert(savedRow(item)));
  return true;
}

/** Add an opportunity to the tracker. Returns 'added', 'exists' or 'full'. */
export function track(r) {
  if (state.applications.some((a) => a.id === r.id)) return 'exists';
  if (state.applications.length >= LIMIT) return 'full';
  const app = { id: r.id, title: r.title, url: r.url || '', status: 'Saved', deadline: /^\d{4}-\d{2}-\d{2}$/.test(r.deadline || '') ? r.deadline : '', notes: '' };
  rememberEmployer(r);
  state.applications = [app, ...state.applications];
  noteTool('Added to applications');
  emit();
  cloud('track', () => db.from('applications').upsert(appRow(app)));
  return 'added';
}

export function updateApplication(id, patch) {
  const app = state.applications.find((a) => a.id === id);
  if (!app) return;
  const step = { Applied: 'applied', Interview: 'interview', Offer: 'offer' }[patch.status];
  if (step && patch.status !== app.status) {
    schoolTrack(step);
    logActivity(step === 'interview' ? 'interview' : step);
    if (step === 'applied') {
      const known = read(EMPLOYER_KEY, {})[id];
      if (known) schoolEmployer(known, 'applied');
    }
  }
  Object.assign(app, patch);
  emit();
  cloud('update', () => db.from('applications').update(appRow(app)).eq('id', id));
}

export function removeApplication(id) {
  state.applications = state.applications.filter((a) => a.id !== id);
  emit();
  cloud('remove', () => db.from('applications').delete().eq('id', id));
}

export function saveProfile(p) {
  state.profile = cleanProfile(p);
  emit();
  if (state.user) cloud('profile', () => upsertProfile(state.profile, state.user.id));
}

/** Delete everything: this browser's copy and, when signed in, the account's rows. */
export async function deleteWorkspace() {
  work?.stop();
  if (db && state.user) {
    const results = await Promise.all([
      db.from('saved_opportunities').delete().eq('user_id', state.user.id),
      db.from('applications').delete().eq('user_id', state.user.id),
      db.from('profiles').delete().eq('id', state.user.id),
      db.from('roadmaps').delete().eq('user_id', state.user.id),
      // Emptied, not removed, so their other devices clear their copies too.
      db.from('saved_work').update({ data: null }).eq('user_id', state.user.id),
      db.from('resume_files').delete().eq('user_id', state.user.id),
    ]);
    // A table that isn't there yet (its SQL file hasn't been run) has nothing to delete.
    const failed = results.find((r) => r.error && !['42P01', 'PGRST205'].includes(r.error.code));
    if (failed) {
      saveWork(state.user);
      throw failed.error;
    }
  }
  state.profile = {};
  state.saved = [];
  state.applications = [];
  const keep = state.user?.id;
  clearPrivateData();
  await clearResumeFile();
  if (keep) {
    write(KEYS.owner, keep); // still signed in
    write(LAST_ACCOUNT, keep);
    saveWork(state.user);
  }
  emit();
}

/** Delete the account for good: the server stops Pro billing and removes the user and their data. */
export async function deleteAccount() {
  const token = await accessToken();
  if (!token) throw new Error('Sign in again, then delete your account.');
  const res = await fetch('/api/account/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirm: 'DELETE' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Your account couldn’t be deleted. Try again in a minute.');
  await signOut({ local: true }); // the session is gone on the server already
  return data;
}

export function exportData() {
  return {
    exportedAt: new Date().toISOString(),
    account: state.user ? state.user.email : null,
    profile: state.profile,
    saved: state.saved,
    applications: state.applications,
    roadmap: getRoadmap(),
    ...Object.fromEntries(SAVED_KINDS.map((k) => [k, read(`fieldwork-${k}`, null)])),
  };
}
