// Tells the server what a visitor looked at and which tools they used, for the owner's private
// visit count (lib/visits.mjs, /admin → Visitors). Sends the page's address without its ?query (and,
// inside the app, its #page, never a sign-in token), the name of the site that linked here, a
// ?utm_source= tag when the link carries one, the name of a tool when one is used and how it ended
// ("ok", "needs sign-in", …). Never anything typed: no search words, no résumé, no names.
// No cookie and nothing stored. Not sent from the phone app, from a browser that asks not to be
// tracked, or from the owner's.
import { inApp } from './platform.js';

const STEP_LIMIT = 25; // per report; the server takes no more
const WAIT = 4000; // gather a few steps into one report

let queue = [];
let timer = 0;
let signedIn = false;
let lastPage = '';
let ref = '';
let utm = '';

function counted() {
  try {
    if (inApp() || navigator.webdriver || navigator.globalPrivacyControl || navigator.doNotTrack === '1') return false;
    if (/^\/(admin|contract)(\/|$)/.test(location.pathname)) return false;
    try {
      if (localStorage.getItem('fieldwork-not-counted')) return false;
    } catch {
      /* storage blocked: count it */
    }
    return true;
  } catch {
    return false;
  }
}

/** The page as a short address: the path, plus the app's own "#view/sub" when it's one of ours. */
export function here() {
  const hash = /^#[a-z]{2,20}(\/[a-z0-9-]{1,40})?$/.test(location.hash) ? location.hash : '';
  return location.pathname + hash;
}

function send() {
  clearTimeout(timer);
  timer = 0;
  while (queue.length) {
    const now = Date.now();
    const steps = queue.splice(0, STEP_LIMIT).map(({ t, ...s }) => ({ ...s, ago: Math.max(0, now - t) }));
    try {
      fetch('/api/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ steps, ref, utm, signedIn }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* never in the way of the page */
    }
  }
}

function push(step, now = false) {
  if (!counted()) return;
  queue.push({ ...step, t: Date.now() });
  if (now || queue.length >= STEP_LIMIT) return send();
  if (!timer) timer = setTimeout(send, WAIT);
}

/** Once, when the page opens: counts the visit straight away and sends what's left when the visitor leaves. */
export function countVisit() {
  try {
    try {
      const host = new URL(document.referrer).host;
      if (host && host !== location.host) ref = host;
    } catch {
      /* no referrer */
    }
    utm = (new URLSearchParams(location.search).get('utm_source') || '').slice(0, 40);
    addEventListener('pagehide', send);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && send());
    notePage(true);
  } catch {
    /* never in the way of the page */
  }
}

/** A page (or a page inside the app) was opened. */
export function notePage(now = false) {
  const path = here();
  if (path === lastPage) return;
  lastPage = path;
  push({ kind: 'page', path }, now);
}

/** A tool was used: its name (never what was typed) and how it ended. */
export function noteTool(what, result = 'ok') {
  const name = String(what || '').replace(/[^\p{L}\p{N} .,:()'’/&+-]/gu, '').trim().slice(0, 80);
  if (name) push({ kind: 'tool', path: here(), what: name, result: RESULTS.includes(result) ? result : 'failed' });
}

/** Whether the visitor is signed in (a yes or no; the account itself is never sent). */
export function setSignedIn(yes) {
  signedIn = !!yes;
}

export const RESULTS = ['ok', 'needs sign-in', 'needs Pro', 'limit reached', 'failed'];

/** How a tool's request ended, from its HTTP status and error code. */
export function outcome(status, code = '') {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 401 || code === 'signin_required' || code === 'access_required') return 'needs sign-in';
  if (code === 'pro_required' || code === 'pro_paused' || status === 402) return 'needs Pro';
  if (status === 429 || /limit|used|busy|week/.test(String(code))) return 'limit reached';
  return 'failed';
}

// The owner-facing names of the tools that run through proPost/proStream (public/js/pro.js).
const TOOLS = {
  'scout/lite': 'Local Scout (free)',
  'pro/scout': 'Local Scout',
  'pro/coach': 'Coach chat',
  'pro/application': 'Application drafts',
  'pro/review': 'Résumé review',
  'resume-check/open': 'Résumé check: opened the rest',
  'pro/resume-import': 'Résumé import',
  'pro/letter': 'Letter writer',
  'pro/interview/start': 'Interview practice',
  'pro/interview/answer': 'Interview answer',
  'pro/email': 'Email to a lab',
  'pro/briefing': 'Lab briefing',
  'pro/connect': 'Connect search',
  'pro/connect-email': 'Connect email',
  'pro/draft-coach': 'Draft coach',
  'pro/form': 'Form filler',
  'pro/apply-email': 'Application email',
  'pro/local-email': 'Local Scout email',
};

/** "/api/pro/review" -> "Résumé review" (an unknown tool keeps its short address). */
export function toolName(path) {
  const key = String(path || '').split('?')[0].replace(/^\/api\//, '');
  return TOOLS[key] || key.replace(/^pro\//, '');
}
