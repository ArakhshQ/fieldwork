// The free résumé check, as shown on /resume-check and in AI Studio: the score, the first fixes in full,
// the visitor's own lines that also have a rewrite waiting, and one honest way to open them.
import { el, scoreRing } from './ui.js';
import { icon } from './icons.js';
import { noteTool, outcome } from './visit.js';

const KEY = 'fieldwork-resume-check'; // on this device: the sealed review and the text it was made from
const RESUME = 'fieldwork-resume';
const TRIAL_DAYS = 3;

export const MAX_FILE = 4 * 1024 * 1024;

/** The last check on this device, or null. */
export function lastCheck() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    return c?.sealed && Date.now() - c.at < 30 * 86400000 ? c : null;
  } catch {
    return null;
  }
}
export function forgetCheck() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
}

function keep({ check, text, sealed }) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ sealed, text, score: check.score, more: check.locked.length + check.moreMissing, at: Date.now() }));
    // The same place the app keeps it, so the other tools can use it. An earlier résumé is left alone.
    if (!JSON.parse(localStorage.getItem(RESUME) || '""')) localStorage.setItem(RESUME, JSON.stringify(text.slice(0, 6000)));
  } catch {
    /* storage blocked: the result still shows */
  }
}

const base64 = (file) =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => no(new Error('Couldn’t read that file.'));
    r.readAsDataURL(file);
  });

/** Run a free check on a file or on text. Throws an Error with a message to show (and its code). */
export async function runCheck({ file, text = '', target = '' }) {
  if (file && file.size > MAX_FILE) throw new Error('That file is over 4 MB.');
  const body = file ? { file: await base64(file), target } : { text, target };
  let res;
  try {
    res = await fetch('/api/resume-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Couldn’t reach Internium. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  noteTool('Free résumé check', outcome(res.status, data.code));
  if (!res.ok) throw Object.assign(new Error(data.error || 'The check didn’t finish. Try again.'), { code: data.code });
  keep(data);
  return data;
}

function fixCard(f, i, locked) {
  const card = el('article', null, `fix${locked ? ' fix-locked' : ''}`);
  const body = el('div', null, 'fix-body');
  if (f.original) {
    const before = el('p', null, 'before');
    before.append(el('small', locked ? 'Your line' : 'Before'), document.createTextNode(f.original));
    body.append(before);
  }
  if (locked) {
    // Bars, not blurred words: the rewrite itself isn't sent until it's opened.
    const bars = el('p', null, 'fix-bars');
    bars.append(el('small', 'Rewrite ready'), el('span'), el('span'), icon('lock'));
    body.append(bars);
  } else {
    const after = el('p', null, 'after');
    after.append(el('small', f.original ? 'After' : 'Add'), document.createTextNode(f.suggestion));
    body.append(after);
  }
  if (f.why) body.append(el('p', f.why, 'why'));
  card.append(el('span', String(i + 1), 'fix-num'), body);
  return card;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The result. `offer`: 'trial' (3 free days first), 'pro' (they've had a plan before) or '' (nothing to
 * sell here: checkout is off, or this is the phone app).
 */
export function checkView(check, { offer = '', base = '/', week = false } = {}) {
  const box = el('div', null, 'check-result');
  const head = el('section', null, 'check-head');
  const words = el('div');
  words.append(el('p', 'Your résumé score', 'eyebrow-line'), el('h2', check.headline || 'Here’s your review'));
  if (check.strengths?.length) {
    const ul = el('ul', null, 'check-good');
    for (const s of check.strengths.slice(0, 3)) ul.append(el('li', s));
    words.append(ul);
  }
  head.append(scoreRing(check.score, 'out of 100'), words);
  box.append(head);

  const list = el('section', null, 'check-fixes');
  const all = check.fixes.length + check.locked.length;
  if (all) list.append(el('h3', `${plural(all, 'line', 'lines')} to make stronger`));
  check.fixes.forEach((f, i) => list.append(fixCard(f, i, false)));
  for (const m of check.missing || []) {
    const p = el('p', null, 'check-missing');
    p.append(el('strong', 'Worth adding: '), document.createTextNode(m));
    list.append(p);
  }

  const more = [check.locked.length && plural(check.locked.length, 'more rewritten line', 'more rewritten lines'), check.moreMissing && plural(check.moreMissing, 'more thing to add', 'more things to add'), check.tailoring && 'how to fit it to this role'].filter(Boolean);
  if (offer && more.length) {
    const panel = el('aside', null, 'check-unlock');
    const text = el('div');
    text.append(el('h3', 'The rest is written and waiting.'), el('p', `${more.join(', ').replace(/, ([^,]*)$/, ' and $1')}. Pro also fills in applications and writes your emails.`));
    const go = el('a', offer === 'trial' ? `Open them free for ${TRIAL_DAYS} days` : 'Open them with Pro', 'button');
    go.href = `${base}#plans/${offer === 'trial' ? 'trial' : 'monthly'}`;
    go.addEventListener('click', () => noteTool('Résumé check: open the rest'));
    const ends = new Date(Date.now() + TRIAL_DAYS * 86400000).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
    if (week) {
      const w = el('a', 'Or 7 days for $6.99, no renewal', 'check-week');
      w.href = `${base}#plans/week`;
      w.addEventListener('click', () => noteTool('Résumé check: week pass'));
      panel.append(text, go, w);
    } else panel.append(text, go);
    panel.append(el('p', offer === 'trial' ? `$0 today. $19.99 a month from ${ends}, unless you cancel before then. Card needed.` : '$19.99 a month. Cancel anytime. Payments aren’t refunded.', 'fine'));
    list.append(panel);
  }
  check.locked.forEach((f, i) => list.append(fixCard(f, check.fixes.length + i, true)));
  box.append(list);
  return box;
}

/** While the AI reads: what it's doing, in order. Returns { node, stop }. */
export function checkProgress() {
  const steps = ['Reading your résumé', 'Scoring it the way a recruiter would', 'Rewriting your weakest lines', 'Almost done'];
  const node = el('div', null, 'check-progress');
  node.setAttribute('role', 'status');
  const page = el('div', null, 'check-page');
  for (let i = 0; i < 9; i++) page.append(el('i'));
  page.append(el('b'));
  const line = el('p', steps[0]);
  node.append(page, line, el('p', 'About 30 seconds.', 'fine'));
  let i = 0;
  const timer = setInterval(() => {
    i = Math.min(i + 1, steps.length - 1);
    line.textContent = steps[i];
  }, 8000);
  return { node, stop: () => clearInterval(timer) };
}
