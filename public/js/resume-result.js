// The free résumé check, as shown on /resume-check and in AI Studio: the reading room while it runs, then
// the score on a watch-dial, the review on paper (what works, the first fixes as before and after, one
// thing to add), the visitor's own lines whose rewrites are sealed, and one honest way to open them.
// Styles: /resume-result.css. The sealed rewrites never reach this page: only the visitor's own lines do.
import { el } from './ui.js';
import { icon } from './icons.js';
import { noteTool, outcome } from './visit.js';
import { openOfferSheet, renderReceipt } from './offer-sheet.js';

const KEY = 'fieldwork-resume-check'; // on this device: the sealed review and the text it was made from
const RESUME = 'fieldwork-resume';
const TRIAL_DAYS = 3;
const SVG = 'http://www.w3.org/2000/svg';

export const MAX_FILE = 4 * 1024 * 1024;

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const today = () => new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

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

/**
 * Run a free check on a file or on text. Throws an Error with a message to show (and its code).
 * `onStage(name)` hears the real steps: 'reading' (the file is read here), 'sent' (the request is on its way).
 */
export async function runCheck({ file, text = '', target = '', onStage = null }) {
  if (file && file.size > MAX_FILE) throw new Error('That file is over 4 MB.');
  onStage?.('reading');
  const body = file ? { file: await base64(file), target } : { text, target };
  let res;
  try {
    const pending = fetch('/api/resume-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    onStage?.('sent');
    res = await pending;
  } catch {
    throw new Error('Couldn’t reach Internium. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  noteTool('Free résumé check', outcome(res.status, data.code));
  if (!res.ok) throw Object.assign(new Error(data.error || 'The check didn’t finish. Try again.'), { code: data.code });
  keep(data);
  return data;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const list = (parts) => parts.join(', ').replace(/, ([^,]*)$/, ' and $1');

/* ------------------------------------------------------------------------------------------ the dial */

/** A thin watch-dial: 60 ticks that light up to the score while the number rolls. */
function scoreDial(score) {
  const v = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const wrap = el('div', null, 'rr-dial');
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', `Score: ${v} out of 100`);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 200 200');
  svg.setAttribute('aria-hidden', 'true');
  const ring = document.createElementNS(SVG, 'circle');
  ring.setAttribute('class', 'rr-dial-ring');
  ring.setAttribute('cx', '100');
  ring.setAttribute('cy', '100');
  ring.setAttribute('r', '84');
  ring.setAttribute('pathLength', '100');
  const arc = ring.cloneNode();
  arc.setAttribute('class', 'rr-dial-arc');
  arc.setAttribute('transform', 'rotate(-90 100 100)');
  svg.append(ring, arc);
  const lit = Math.round((v / 100) * 60);
  const ticks = [];
  for (let i = 0; i < 60; i++) {
    const t = document.createElementNS(SVG, 'line');
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const long = i % 5 === 0;
    const r1 = long ? 64 : 68;
    t.setAttribute('x1', String(100 + Math.cos(a) * r1));
    t.setAttribute('y1', String(100 + Math.sin(a) * r1));
    t.setAttribute('x2', String(100 + Math.cos(a) * 74));
    t.setAttribute('y2', String(100 + Math.sin(a) * 74));
    t.setAttribute('class', `rr-tick${long ? ' long' : ''}`);
    if (i < lit) {
      t.classList.add('on');
      t.style.setProperty('--i', String(i));
      ticks.push(t);
    }
    svg.append(t);
  }
  const value = el('div', null, 'rr-dial-value');
  const num = el('strong', '0');
  value.append(num, el('span', 'out of 100'));
  wrap.append(svg, value);

  const finish = () => {
    num.textContent = String(v);
    wrap.style.setProperty('--p', String(v));
    wrap.classList.add('is-lit');
  };
  if (reduced()) finish();
  else
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        wrap.style.setProperty('--p', String(v));
        wrap.classList.add('is-lit');
        const t0 = performance.now();
        const dur = 900;
        const step = (now) => {
          const k = Math.min(1, (now - t0) / dur);
          const e = 1 - Math.pow(1 - k, 3);
          num.textContent = String(Math.round(v * e));
          if (k < 1) requestAnimationFrame(step);
          else num.textContent = String(v);
        };
        requestAnimationFrame(step);
      }),
    );
  return wrap;
}

/* ------------------------------------------------------------------------------------------ the review */

function fixItem(f, n) {
  const li = el('li', null, 'rr-fix');
  li.append(el('span', String(n), 'rr-num'));
  const body = el('div', null, 'rr-fix-body');
  if (f.original) {
    const before = el('p', null, 'rr-before');
    before.append(el('small', 'Before'), el('span', f.original));
    body.append(before);
  }
  const after = el('p', null, 'rr-after');
  const mark = el('mark', f.suggestion);
  after.append(el('small', f.original ? 'After' : 'Add'), mark);
  body.append(after);
  if (f.why) body.append(el('p', f.why, 'rr-why'));
  li.append(body);
  return li;
}

function sealedItem(f, n) {
  const li = el('li', null, 'rr-fix rr-fix-sealed');
  li.append(el('span', String(n), 'rr-num'));
  const body = el('div', null, 'rr-fix-body');
  if (f.original) {
    const own = el('p', null, 'rr-before');
    own.append(el('small', 'Your line'), el('span', f.original));
    body.append(own);
  }
  // Blank bars, not blurred words: the rewrite itself isn't on this page until it's opened.
  const bars = el('p', null, 'rr-bars');
  bars.setAttribute('aria-label', 'Rewrite written and sealed');
  bars.append(el('small', 'Rewrite'), el('i'), el('i'), el('i'));
  body.append(bars);
  li.append(body);
  return li;
}

/**
 * The result. `offer`: 'trial' (3 free days first), 'pro' (they've had a plan before) or '' (nothing to
 * sell here: checkout is off, or this is the phone app). `base` is '/' on the website and '' inside the app.
 */
export function checkView(check, { offer = '', base = '/', week = false } = {}) {
  const box = el('div', null, 'check-result rr');
  const fixes = check.fixes || [];
  const locked = check.locked || [];
  const all = fixes.length + locked.length;

  // 1. The score
  const score = el('section', null, 'rr-score');
  const copy = el('div', null, 'rr-score-copy');
  copy.append(el('p', `Your résumé score · ${today()}`, 'rr-eyebrow'), el('h2', check.headline || 'Here’s your review', 'rr-headline'));
  copy.append(el('p', 'Internium’s own reading, made for internships and research. Not stored: your result stays in this browser.', 'rr-receipt'));
  score.append(scoreDial(check.score), copy);
  box.append(score);

  // 2. The review, on paper
  const sheet = el('article', null, 'rr-sheet ds-paper');
  const head = el('header', null, 'rr-sheet-head');
  head.append(el('p', 'Your review', 'rr-eyebrow'), el('h3', all ? `${plural(all, 'line', 'lines')} to make stronger` : 'Your review', 'rr-sheet-title'));
  sheet.append(head);

  if (check.strengths?.length) {
    const works = el('section', null, 'rr-works');
    works.append(el('h4', 'What works'));
    const ul = el('ul');
    for (const s of check.strengths.slice(0, 3)) {
      const li = el('li');
      li.append(icon('check', 'icon rr-tick-icon'), el('span', s));
      ul.append(li);
    }
    works.append(ul);
    sheet.append(works);
  }

  if (fixes.length) {
    const open = el('section', null, 'rr-open');
    open.append(el('h4', fixes.length === 1 ? 'Your first fix' : `Your first ${fixes.length} fixes`));
    const ol = el('ol', null, 'rr-fixes');
    fixes.forEach((f, i) => ol.append(fixItem(f, i + 1)));
    open.append(ol);
    sheet.append(open);
  }

  for (const m of check.missing || []) {
    const p = el('p', null, 'rr-missing');
    p.append(icon('plus', 'icon'), el('strong', 'Worth adding'), el('span', m));
    sheet.append(p);
  }

  const more = [locked.length && plural(locked.length, 'more rewritten line', 'more rewritten lines'), check.moreMissing && plural(check.moreMissing, 'more thing to add', 'more things to add'), check.tailoring && 'how to fit it to this role'].filter(Boolean);

  if (locked.length) {
    const sealed = el('section', null, `rr-sealed${offer ? ' has-offer' : ''}`);
    sealed.append(el('h4', `${plural(locked.length, 'more fix', 'more fixes')}, sealed`));
    const ol = el('ol', null, 'rr-fixes');
    locked.forEach((f, i) => ol.append(sealedItem(f, fixes.length + i + 1)));
    sealed.append(ol);
    const wax = el('span', offer ? 'Pro' : null, offer ? 'ds-seal s-72 rr-wax' : 'rr-lock');
    wax.setAttribute('aria-hidden', 'true');
    if (!offer) wax.append(icon('lock'));
    sealed.append(wax);
    sheet.append(sealed);
  }
  box.append(sheet);

  // 3. One honest way to open the rest
  if (offer && more.length) {
    const panel = el('aside', null, 'rr-unlock');
    const words = el('div', null, 'rr-unlock-copy');
    const n = locked.length;
    words.append(
      el('h3', n ? `${plural(n, 'more fix is', 'more fixes are')} written and sealed in this browser.` : 'The rest is written and sealed in this browser.'),
      el('p', `${offer === 'trial' ? `They open with Pro, free for ${TRIAL_DAYS} days.` : 'They open with Pro.'} Sealed: ${list(more)}. Pro also tailors your résumé to each listing, fills in applications and writes your emails.`),
    );
    const go = el('a', 'Open them', 'button large');
    go.href = `${base}#plans/${offer === 'trial' ? 'trial' : 'monthly'}`;
    go.addEventListener('click', (e) => {
      noteTool('Résumé check: open the rest');
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      openOfferSheet({ from: 'resume', prefer: 'week' });
    });
    const actions = el('div', null, 'rr-unlock-actions');
    actions.append(go);
    if (week) {
      const w = el('a', 'Or 7 days for $6.99, no renewal', 'rr-week');
      w.href = `${base}#plans/week`;
      w.addEventListener('click', () => noteTool('Résumé check: week pass'));
      actions.append(w);
    }
    const ends = new Date(Date.now() + TRIAL_DAYS * 86400000).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
    const terms = el('div', null, 'rr-unlock-terms');
    if (offer === 'trial') terms.append(renderReceipt());
    terms.append(el('p', offer === 'trial' ? `$0 today. $19.99 a month from ${ends}, unless you cancel before then. Card needed.` : '$19.99 a month. Cancel anytime. Payments aren’t refunded.', 'fine'));
    const seal = el('span', 'Pro', 'ds-seal rr-unlock-seal');
    seal.setAttribute('aria-hidden', 'true');
    panel.append(seal, words, actions, terms);
    box.append(panel);
  }
  return box;
}

/* ------------------------------------------------------------------------------------------ the reading room */

const STEPS = ['Reading your résumé', 'Scoring it', 'Writing your first fixes'];

/**
 * While the AI reads: the student's own lines on paper with a scan line passing over them (blank lines when
 * the browser couldn't read the file), and the real steps. Returns { node, stop, step(i), done() }.
 * `step(0)` reading, `step(1)` once the request is on its way, `step(2)` after a while waiting for the answer.
 */
export function checkProgress({ lines = null, name = '' } = {}) {
  const node = el('div', null, 'rr-room');
  node.setAttribute('role', 'status');
  node.setAttribute('aria-live', 'polite');

  const sheet = el('div', null, 'rr-room-sheet ds-paper');
  const page = el('div', null, 'rr-room-page');
  if (lines?.length) {
    sheet.classList.add('has-words');
    lines.slice(0, 26).forEach((l, i) => {
      const p = el('p', l, i === 0 ? 'rr-room-name' : '');
      page.append(p);
    });
  } else {
    const widths = [44, 70, 0, 92, 86, 64, 0, 96, 82, 90, 58, 0, 88, 94, 72, 0, 84, 66];
    for (const w of widths) {
      const i = el('i', null, w ? '' : 'gap');
      if (w) i.style.setProperty('--w', `${w}%`);
      page.append(i);
    }
  }
  const scan = el('span', null, 'rr-scan');
  scan.setAttribute('aria-hidden', 'true');
  sheet.append(page, scan);
  if (name) sheet.append(el('span', name, 'rr-room-file'));

  const rail = el('ol', null, 'rr-steps');
  const items = STEPS.map((s) => {
    const li = el('li');
    li.append(el('span', null, 'rr-step-dot'), el('span', s));
    rail.append(li);
    return li;
  });
  const live = el('p', STEPS[0], 'ds-sr');
  const note = el('p', 'About 30 seconds. Keep this page open.', 'rr-room-note');
  node.append(sheet, rail, note, live);

  let current = -1;
  let later = 0;
  const step = (i) => {
    if (i <= current) return;
    current = Math.min(i, STEPS.length - 1);
    items.forEach((li, k) => {
      li.classList.toggle('is-done', k < current);
      li.classList.toggle('is-now', k === current);
    });
    live.textContent = STEPS[current];
    clearTimeout(later);
    if (current === 1) later = setTimeout(() => step(2), 9000);
  };
  step(0);
  return {
    node,
    step,
    done() {
      clearTimeout(later);
      items.forEach((li) => {
        li.classList.remove('is-now');
        li.classList.add('is-done');
      });
      live.textContent = 'Your review is ready.';
      node.classList.add('is-done');
    },
    stop: () => clearTimeout(later),
  };
}
