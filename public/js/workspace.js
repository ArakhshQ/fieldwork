// The application workspace: everything for one application, in five steps.
// With Pro, Internium does each step (reads the listing, tailors the résumé, writes the
// answers and the email, sends it from Gmail and drafts the follow-up). On Free, the same
// steps are a guide the student works through by hand. Nothing is sent without a click.
import { inApp } from './platform.js';
import { noteTool, outcome } from './visit.js';
import { $, el, toast, daysUntil, shortDate, safeLink, externalLink, celebrate, copyText } from './ui.js';
import { getState, getResume, setResume, track, updateApplication, STAGES, getOutreach, markReplied } from './store.js';
import { resumeFileCard } from './resume-file.js';
import { icon } from './icons.js';
import { ensurePro, proPost, profilePayload, isPro, aiAvailable, creditCost, writeToProfessor, draftFollowUp } from './pro.js';
import { mailEditor } from './mail-editor.js';
import { gmailAvailable, gmailRepliesAvailable, checkReplies } from './gmail.js';
import { downloadDocx } from './docx.js';
import { applyPanel, planFor } from './apply-ai.js';

// ---- Per-application progress, kept in this browser ------------------------------------

const KEY = 'fieldwork-assist';
const KEEP = 60;
function loadAll() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
export function getAssist(id) {
  return loadAll()[id] || {};
}
function setAssist(id, patch) {
  const all = loadAll();
  all[id] = { ...(all[id] || {}), ...patch, at: new Date().toISOString() };
  const ids = Object.keys(all).sort((a, b) => (all[b].at || '').localeCompare(all[a].at || ''));
  for (const old of ids.slice(KEEP)) delete all[old];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    toast('Your browser’s storage is full, so this step wasn’t saved.');
  }
  return all[id];
}

/** Save work done elsewhere (e.g. the application builder) so this application starts with it. */
export const seedAssist = (id, patch) => setAssist(id, patch);

const isLab = (a) => /^(nih|nsf):/.test(a.id);
const STEP_NAMES = ['Read the listing', 'Get your résumé ready', 'Write it', 'Send it', 'Follow up'];

/** Which of the five steps are done, for the board and the workspace. */
export function stepsDone(a) {
  const s = getAssist(a.id);
  const sent = ['Applied', 'Interview', 'Offer'].includes(a.status) || !!s.submittedAt;
  return [
    !!(s.read || s.readByHand),
    !!(s.review || s.resumeReady),
    !!(s.email || s.wroteByHand),
    sent,
    !!(s.repliedAt || s.followups),
  ];
}
/** "Step 2 of 5: Get your résumé ready", or null when everything is done. */
export function nextStepLabel(a) {
  if (isLab(a)) return getOutreach(a.id) ? null : 'Next: email the professor';
  const done = stepsDone(a);
  const i = done.indexOf(false);
  if (i === -1 || a.status === 'Closed' || a.status === 'Offer') return null;
  return `Step ${i + 1} of 5: ${STEP_NAMES[i]}`;
}
export const workspaceHref = (id) => `#applications/${encodeURIComponent(id)}`;

/** Add an opportunity (if needed) and open its workspace. */
export function startApplying(r, patch = {}) {
  const result = track(r);
  if (result === 'full') return toast('Applications is full. Remove an old one first.');
  if (result === 'added' && Object.keys(patch).length) updateApplication(r.id, patch);
  location.hash = workspaceHref(r.id);
}

// ---- Small building blocks ----------------------------------------------------------

function btn(text, iconName, cls = 'button') {
  const b = el('button', null, cls);
  b.type = 'button';
  if (iconName) b.append(icon(iconName));
  b.append(el('span', text));
  return b;
}
function costChip(action) {
  const c = creditCost(action);
  return c ? el('span', `${c} credits`, 'cost-chip') : null;
}
/** A Pro button: on Free it says what Pro would do and opens the upgrade dialog. */
function aiButton(text, action, onRun) {
  const wrap = el('div', null, 'ai-row');
  const b = btn(text, 'sparkle', 'button');
  if (!isPro()) b.append(el('em', 'Pro', 'pro-badge'));
  b.addEventListener('click', async () => {
    if (!(await ensurePro(text))) return;
    b.disabled = true;
    b.classList.add('is-busy');
    try {
      await onRun();
    } catch (e) {
      toast(e.message || 'That didn’t work. Try again.');
    } finally {
      b.disabled = false;
      b.classList.remove('is-busy');
    }
  });
  wrap.append(b);
  const c = isPro() ? costChip(action) : null;
  if (c) wrap.append(c);
  return wrap;
}
function check(label, checked, onChange) {
  const l = el('label', null, 'check');
  const box = Object.assign(el('input'), { type: 'checkbox', checked: !!checked });
  box.addEventListener('change', () => onChange(box.checked));
  l.append(box, el('span', label));
  return l;
}
function guide(items) {
  const ul = el('ul', null, 'guide-list');
  for (const t of items) ul.append(el('li', t));
  return ul;
}
function withPro(text) {
  const p = el('p', null, 'with-pro');
  p.append(el('strong', 'With Pro: '), document.createTextNode(text));
  return p;
}
function copyBlock(label, text) {
  const box = el('div', null, 'copy-block');
  const head = el('div', null, 'copy-head');
  const c = btn('Copy', 'copy', 'button small ghost');
  c.addEventListener('click', () => copyText(text));
  head.append(el('strong', label), c);
  box.append(head, el('p', text, 'copy-text'));
  return box;
}

// ---- The view -----------------------------------------------------------------------------

let currentId = null;
let openStep = null; // which step is open; null = the first one not done yet
// The plan (Pro or Free) and Gmail settings arrive after the page loads; repaint when they do.
window.addEventListener('fieldwork:plan', () => currentId && rerender());
window.addEventListener('fieldwork:config', () => currentId && rerender());
window.addEventListener('fieldwork:resume-file', () => currentId && rerender());

/** Called by the router for #applications and #applications/<id>. */
export function showApplications(sub) {
  const id = sub ? decodeURIComponent(sub) : '';
  const app = id && getState().applications.find((a) => a.id === id);
  const ws = $('workspace');
  $('board-area').hidden = !!app;
  ws.hidden = !app;
  if (app && id !== currentId) openStep = null;
  currentId = app ? id : null;
  if (id && !app) {
    toast('That application isn’t in your list anymore.');
    history.replaceState(null, '', '#applications');
  }
  if (app) render();
}

function rerender() {
  const y = scrollY;
  render();
  scrollTo({ top: y });
}

/** Open one step and bring it into view. */
function goTo(i) {
  openStep = i;
  render();
  requestAnimationFrame(() => document.getElementById(`ws-step-${i + 1}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

const MANUAL = ['readByHand', 'resumeReady', 'wroteByHand'];

function summaries(a, s, done) {
  const r = s.read;
  const how = s.apply?.method === 'email' ? 'by email' : s.apply?.method === 'online' ? 'online form' : '';
  const d = r?.deadline?.date || (a.status !== 'Applied' ? a.deadline : '');
  return [
    [r ? (r.eligibility.verdict === 'likely' ? 'You likely qualify' : r.eligibility.verdict === 'unlikely' ? 'You may not qualify' : 'Eligibility unclear') : done[0] ? 'Done' : '', d ? `due ${shortDate(d + 'T12:00:00')}` : '', how].filter(Boolean).join(' · '),
    s.review ? `Scored ${s.review.score} of 100` : done[1] ? 'Ready' : '',
    s.form ? 'Form answers drafted' : s.email ? 'Email written' : done[2] ? 'Done' : '',
    s.submittedAt ? `Sent ${shortDate(s.submittedAt)}` : done[3] ? 'Applied' : '',
    s.repliedAt ? 'They replied' : s.followups ? 'Followed up' : done[3] && a.deadline ? `Follow up ${shortDate(a.deadline + 'T12:00:00')}` : '',
  ];
}

function render() {
  const a = getState().applications.find((x) => x.id === currentId);
  const ws = $('workspace');
  if (!a) return;
  const s = getAssist(a.id);
  const back = el('a', null, 'back-link');
  back.href = '#applications';
  back.append(icon('arrow', 'icon flip'), el('span', 'All applications'));

  const head = el('header', null, 'ws-head');
  const titleBox = el('div', null, 'ws-title');
  const org = s.read?.organization;
  if (org) titleBox.append(el('p', org, 'eyebrow-line'));
  titleBox.append(el('h1', s.read?.title || a.title));
  const meta = el('div', null, 'chip-row');
  const stage = el('select', null, 'stage-select');
  stage.setAttribute('aria-label', 'Stage');
  for (const st of STAGES) stage.append(el('option', st));
  stage.value = a.status;
  stage.addEventListener('change', () => {
    updateApplication(a.id, { status: stage.value });
    rerender();
  });
  meta.append(stage);
  const d = daysUntil(a.deadline);
  if (a.deadline) meta.append(el('span', `${a.status === 'Applied' ? 'Follow up' : 'Due'} ${shortDate(a.deadline + 'T12:00:00')}${d !== null && d >= 0 ? ` · ${d} day${d === 1 ? '' : 's'}` : ''}`, `due-chip ${d !== null && d <= 7 ? 'hot' : ''}`));
  if (safeLink(a.url)) meta.append(externalLink('Open the listing', a.url, 'link-button'));
  titleBox.append(meta);
  head.append(titleBox);

  // Two columns on a desktop: the steps on the left, the current document on paper on the right.
  const side = el('aside', null, 'ws-side');
  side.setAttribute('aria-label', 'This application');
  const main = el('div', null, 'ws-main');
  if (isLab(a)) {
    side.append(back, head);
    main.append(labSteps(a));
    ws.replaceChildren(side, main);
    return;
  }

  const done = stepsDone(a);
  const n = done.filter(Boolean).length;
  const firstOpen = done.indexOf(false);
  if (openStep === null) openStep = firstOpen === -1 ? 4 : firstOpen;
  const sums = summaries(a, s, done);

  // A bar that stays in view: where you are, and every step one tap away.
  const rail = el('nav', null, 'ws-rail');
  rail.setAttribute('aria-label', 'Steps');
  const fill = el('span', null, 'ws-rail-fill');
  fill.style.width = `${Math.max(0, n - 1) * 20}%`;
  rail.append(fill);
  STEP_NAMES.forEach((name, i) => {
    const b = el('button', null, `ws-dot ${done[i] ? 'done' : ''} ${i === openStep ? 'open' : ''}`);
    b.type = 'button';
    b.setAttribute('aria-current', i === openStep ? 'step' : 'false');
    const dot = el('span', done[i] ? '' : String(i + 1), 'ws-dot-n');
    if (done[i]) dot.append(icon('check'));
    b.append(dot, el('span', name, 'ws-dot-label'));
    b.addEventListener('click', () => goTo(i));
    rail.append(b);
  });
  const status = el('p', null, 'ws-status');
  status.append(
    el('strong', n === 5 ? 'All five steps done.' : openStep >= 0 ? `Step ${openStep + 1} of 5` : `${n} of 5 done`),
    document.createTextNode(n === 5 || openStep < 0 ? '' : ` · ${n} done`),
  );
  if (!isPro() && aiAvailable() && !inApp()) {
    const see = el('a', 'Pro does these for you', 'ws-pro-link');
    see.href = '#plans';
    status.append(see);
  }
  const bar = el('div', null, 'ws-bar');
  bar.append(rail, status);

  side.append(back, head, bar);
  const nodes = [];
  // Pro: one button does every step. Free: what Pro would do here.
  if (isPro() && aiAvailable()) nodes.push(applyPanel(a, s, { getAssist, setAssist, lookForLinks, markSubmitted, rerender }));
  const steps = [stepRead, stepResume, stepWrite, stepSend, stepFollow];
  steps.forEach((fn, i) => nodes.push(stepShell(a, i, done[i], i === openStep, sums[i], i === openStep ? fn(a, s) : null)));
  // Free: after the work, what Pro would do here.
  if (!(isPro() && aiAvailable()) && aiAvailable() && !inApp() && !s.submittedAt) nodes.push(proTeaser(a, s));
  main.append(...nodes);
  ws.replaceChildren(side, main);
}

/** Free: the Apply with AI plan, as a reason to go Pro. */
function proTeaser(a, s) {
  const box = el('section', null, 'ai-apply teaser');
  const h = el('h2');
  h.append(icon('sparkle'), el('span', 'Apply with AI'), el('em', 'Pro', 'pro-badge'));
  box.append(h, el('p', 'With Pro, one press does all of this for you:', 'fine'));
  const list = el('ol', null, 'ai-plan');
  for (const t of planFor(a, s)) {
    const li = el('li', null, 'ai-task todo');
    const text = el('div', null, 'ai-task-text');
    text.append(el('strong', t.label), el('p', t.detail, 'fine'));
    li.append(el('span', null, 'ai-dot'), text);
    list.append(li);
  }
  const see = el('a', 'See Pro', 'button small');
  see.href = '#plans';
  box.append(list, see);
  return box;
}

function stepShell(a, i, done, open, summary, content) {
  const sec = el('section', null, `ws-step ${done ? 'done' : ''} ${open ? 'now' : 'closed'}`);
  sec.id = `ws-step-${i + 1}`;
  const top = el('button', null, 'ws-step-head');
  top.type = 'button';
  top.setAttribute('aria-expanded', String(open));
  const num = el('span', done ? '' : String(i + 1), 'ws-num');
  if (done) num.append(icon('check'));
  const t = el('span', null, 'ws-step-title');
  t.append(el('span', STEP_NAMES[i], 'ws-h'), el('span', open ? content.lead : summary || (done ? 'Done' : 'Not started'), 'fine'));
  top.append(num, t, icon('arrow', `icon ws-chev ${open ? 'up' : ''}`));
  top.addEventListener('click', () => (open ? ((openStep = -1), rerender()) : goTo(i)));
  sec.append(top);
  if (!open) return sec;
  // The open step is the document being worked on: it sits on paper.
  const inner = el('div', null, 'ws-step-body ds-paper');
  inner.append(...content.body);
  if (i < 3 || (i === 3 && done)) {
    const foot = el('div', null, 'ws-foot');
    const next = btn(`Next: ${STEP_NAMES[i + 1]}`, 'arrow', 'button');
    next.addEventListener('click', () => {
      if (i < 3 && !stepsDone(a)[i]) setAssist(a.id, { [MANUAL[i]]: true });
      goTo(i + 1);
    });
    foot.append(next);
    if (i > 0) {
      const back = btn('Back', null, 'link-button');
      back.addEventListener('click', () => goTo(i - 1));
      foot.append(back);
    }
    inner.append(foot);
  }
  sec.append(inner);
  return sec;
}

// ---- Step 1: read the listing ---------------------------------------------------------------

function stepRead(a, s) {
  const body = [];
  const r = s.read;
  if (r) {
    const v = r.eligibility.verdict;
    const verdict = el('p', null, 'ws-verdict');
    verdict.append(el('span', v === 'likely' ? 'You likely qualify' : v === 'unlikely' ? 'You may not qualify' : 'Eligibility unclear', `verdict ${v}`), document.createTextNode(` ${r.eligibility.summary || ''}`));
    body.push(verdict);
    for (const q of r.eligibility.quotes.slice(0, 2)) body.push(el('blockquote', q));
    if (r.requirements.length) {
      const list = el('div', null, 'ws-checks');
      list.append(el('h3', 'What they ask for'));
      const checks = s.checks || {};
      r.requirements.forEach((req, i) =>
        list.append(
          check(`${req.item}${req.detail ? `: ${req.detail}` : ''}`, checks[i], (on) => setAssist(a.id, { checks: { ...(getAssist(a.id).checks || {}), [i]: on } })),
        ),
      );
      body.push(list);
    }
    body.push(howToApply(a, s));
    const again = btn('Read it again', 'refresh', 'link-button');
    again.addEventListener('click', () => {
      setAssist(a.id, { read: null });
      rerender();
    });
    body.push(again);
    const lead = r.deadline.date
      ? `Due ${shortDate(r.deadline.date + 'T12:00:00')}. The page says: “${r.deadline.quote}”`
      : r.deadline.text
        ? `Deadline: ${r.deadline.text} (we couldn’t confirm the exact date on the page).`
        : 'The page doesn’t state a deadline. Check before you rely on one.';
    return { lead, body };
  }

  if (aiAvailable()) {
    const pasteBox = el('details', null, 'paste-toggle');
    pasteBox.append(el('summary', 'Page won’t load? Paste the listing text'));
    const pasted = el('textarea');
    pasted.rows = 5;
    pasted.maxLength = 40000;
    pasted.placeholder = 'Copy everything on the listing page and paste it here.';
    pasteBox.append(pasted);
    body.push(
      aiButton('Read it for me', 'application', async () => {
        const text = pasted.value.trim();
        if (text.length < 200 && !safeLink(a.url)) throw new Error('This application has no link. Paste the listing text instead.');
        const { application } = await proPost('/api/pro/application', { url: safeLink(a.url) ? a.url : '', title: a.title, text, profile: profilePayload(), resume: getResume() });
        const prev = getAssist(a.id).apply || {};
        const ap = application.apply || {};
        setAssist(a.id, {
          read: application,
          linksChecked: 'yes',
          apply: { ...prev, ...ap, url: ap.url || prev.url || '', email: ap.email || prev.email || '', method: ap.method !== 'unclear' ? ap.method : prev.method || '' },
        });
        const patch = {};
        if (application.deadline.date && a.status !== 'Applied') patch.deadline = application.deadline.date;
        if (application.title && a.title.length < 4) patch.title = application.title;
        if (Object.keys(patch).length) updateApplication(a.id, patch);
        rerender();
        toast(application.deadline.date ? 'Read. The deadline is on your card now.' : 'Read. Next, get your résumé ready.');
      }),
      pasteBox,
    );
  }
  body.push(
    el('h3', isPro() ? 'Or do it yourself' : 'What to look for', 'ws-sub'),
    guide(['Who can apply: year, major, citizenship, GPA.', 'The deadline, and whether they review applications as they arrive.', 'Everything they ask for: résumé, cover letter, transcript, references, short answers.', 'How to apply: an online form, or an email to a person.']),
  );
  const dl = el('label', 'Deadline');
  const date = Object.assign(el('input'), { type: 'date', value: a.deadline || '' });
  date.addEventListener('change', () => updateApplication(a.id, { deadline: date.value }));
  dl.append(date);
  body.push(dl, howToApply(a, s));
  if (!isPro() && aiAvailable()) body.push(withPro('Internium opens the listing, checks whether you qualify, finds the deadline and every document they want, and puts it all here in about a minute.'));
  return { lead: 'Find out if you qualify, when it’s due, what they want and how to send it.', body };
}

/** Look on the listing page for the application link and an email (free, no AI). */
async function lookForLinks(a) {
  if (!safeLink(a.url)) return;
  setAssist(a.id, { linksChecked: 'busy' });
  let found = { links: [], emails: [], read: false };
  try {
    const res = await fetch('/api/apply-links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: a.url }) });
    noteTool('How to apply: find the link', outcome(res.status));
    if (res.ok) found = await res.json();
  } catch {
    /* offline: treat as unreadable */
  }
  const prev = getAssist(a.id).apply || {};
  const url = prev.url || found.links[0]?.url || '';
  const email = prev.email || found.emails[0] || '';
  setAssist(a.id, {
    linksChecked: found.read ? 'yes' : 'unreadable',
    apply: { ...prev, url, email, links: found.links, emails: found.emails, method: prev.method || (email && !url ? 'email' : url ? 'online' : '') },
  });
  if (currentId === a.id) rerender();
}

/** How to apply: the form link and email we found, or a clear note that we didn't. */
function howToApply(a, s) {
  const box = el('div', null, 'ws-how');
  box.append(el('h3', 'How to apply'));
  const ap = s.apply || {};
  if (!s.linksChecked && safeLink(a.url)) setTimeout(() => lookForLinks(a), 0);
  const seg = el('div', null, 'segmented');
  for (const [v, label] of [
    ['online', 'Online form'],
    ['email', 'By email'],
  ]) {
    const b = el('button', label, 'seg');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(ap.method === v));
    b.addEventListener('click', () => {
      setAssist(a.id, { apply: { ...getAssist(a.id).apply, method: v } });
      rerender();
    });
    seg.append(b);
  }
  box.append(seg);

  const busy = s.linksChecked === 'busy' || (!s.linksChecked && safeLink(a.url));
  if (busy) box.append(el('p', 'Looking on the listing page for the application link and an email…', 'status loading-line'));

  const facts = el('dl', null, 'ws-facts');
  // The form link
  const linkDd = el('dd');
  if (ap.url) {
    const host = new URL(ap.url).hostname.replace(/^www\./, '');
    const label = ap.links?.find((l) => l.url === ap.url)?.label;
    linkDd.append(externalLink(label && label !== host ? `${label} · ${host}` : host, ap.url, 'link-button ws-link-found'));
    if (ap.links?.length > 1) {
      const more = el('select', null, 'ws-pick');
      more.setAttribute('aria-label', 'Other links we found');
      for (const l of ap.links) more.append(Object.assign(el('option', `${l.label} (${new URL(l.url).hostname})`), { value: l.url }));
      more.value = ap.url;
      more.addEventListener('change', () => (setAssist(a.id, { apply: { ...getAssist(a.id).apply, url: more.value } }), rerender()));
      linkDd.append(more);
    }
  } else if (!busy) {
    linkDd.append(el('span', s.linksChecked === 'unreadable' ? 'We couldn’t open the listing page to look.' : safeLink(a.url) ? 'No application link found on the page.' : 'No listing link saved, so we couldn’t look.', 'ws-none'));
  }
  if (!ap.url && !busy) linkDd.append(manualInput(a, 'url', 'Found it? Paste the application link', 'https://…'));
  // The email
  const mailDd = el('dd');
  if (ap.email) {
    mailDd.append(el('span', ap.email, 'ws-email-found'));
    const c = btn('Copy', 'copy', 'link-button');
    c.addEventListener('click', () => copyText(ap.email));
    mailDd.append(c);
  } else if (!busy) {
    mailDd.append(el('span', s.linksChecked === 'unreadable' ? 'Not checked.' : 'No email address found on the page.', 'ws-none'));
  }
  if (!ap.email && !busy) mailDd.append(manualInput(a, 'email', 'Found one? Add the email', 'careers@company.com'));
  facts.append(el('dt', 'Application form'), linkDd, el('dt', 'Email'), mailDd);
  box.append(facts);
  if (ap.quote) box.append(el('blockquote', ap.quote));
  if (!safeLink(a.url)) box.append(manualInput(a, 'listing', 'Add the listing link so Internium can look', 'https://…'));
  if (s.linksChecked && s.linksChecked !== 'busy' && safeLink(a.url)) {
    const again = btn('Look again', 'refresh', 'link-button');
    again.addEventListener('click', () => lookForLinks(a));
    box.append(again);
  }
  if (!ap.method && !busy) box.append(el('p', 'Pick how they take applications, so “Send it” knows what to do.', 'fine'));
  return box;
}

function manualInput(a, key, label, placeholder) {
  const row = el('form', null, 'ws-manual');
  const inp = Object.assign(el('input'), { type: key === 'email' ? 'email' : 'url', placeholder, maxLength: key === 'email' ? 200 : 2000 });
  inp.setAttribute('aria-label', label);
  const save = el('button', 'Save', 'button small ghost');
  row.append(el('span', label, 'fine'), inp, save);
  row.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = inp.value.trim();
    if (key === 'email' ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) : !safeLink(v)) return toast(key === 'email' ? 'That doesn’t look like an email address.' : 'Use a link that starts with https://');
    if (key === 'listing') {
      updateApplication(a.id, { url: v });
      setAssist(a.id, { linksChecked: '' });
    } else {
      const cur = getAssist(a.id).apply || {};
      setAssist(a.id, { apply: { ...cur, [key]: v, method: cur.method || (key === 'email' ? 'email' : 'online') } });
    }
    rerender();
  });
  return row;
}

// ---- Step 2: résumé -----------------------------------------------------------------------

function stepResume(a, s) {
  const body = [resumeFileCard()];
  const resume = getResume();
  const words = resume ? resume.trim().split(/\s+/).length : 0;

  // The text the AI reads, editable here.
  const textBox = el('div', null, 'ws-resume-text');
  const editor = el('div', null, 'ws-resume-editor');
  editor.hidden = !!resume;
  const t = el('textarea');
  t.rows = 12;
  t.maxLength = 6000;
  t.value = resume;
  t.placeholder = 'Paste the text of your résumé. Internium reads this to tailor it and to write for you.';
  const save = btn('Save text', 'check', 'button small');
  save.addEventListener('click', () => {
    setResume(t.value);
    toast('Résumé text saved.');
    rerender();
  });
  const word = btn('Download as Word', 'download', 'button small ghost');
  word.addEventListener('click', () => (t.value.trim() ? downloadDocx(t.value, `${(getState().profile.name || 'Resume').replace(/\s+/g, '-')}-Resume.docx`) : toast('Add your résumé text first.')));
  const row = el('div', null, 'row-actions');
  row.append(save, word);
  editor.append(t, row);
  if (resume) {
    const line = el('p', null, 'ws-resume-line');
    line.append(el('span', `The text version the AI reads: ${words} words.`, 'fine'));
    const edit = btn('Edit résumé text', 'pen', 'link-button');
    edit.addEventListener('click', () => {
      editor.hidden = !editor.hidden;
      if (!editor.hidden) t.focus();
    });
    line.append(edit);
    textBox.append(line);
  } else textBox.append(el('p', 'Add the text of your résumé too. Internium reads it to tailor your résumé and write in your voice.', 'fine'));
  textBox.append(editor);
  body.push(textBox);

  const r = s.review;
  if (r) {
    const score = el('p', null, 'ws-score');
    score.append(el('strong', String(r.score)), el('span', ` / 100 for this listing. ${r.headline}`));
    body.push(score);
    if (r.fixes?.length) {
      const ul = el('ol', null, 'ws-fixes');
      r.fixes.slice(0, 4).forEach((f, i) => {
        const li = el('li');
        if (f.original) li.append(el('del', f.original));
        li.append(el('ins', f.suggestion), el('small', f.why || ''));
        const cur = getResume();
        if (f.applied) li.append(el('span', 'Changed in your résumé text', 'ws-applied'));
        else if (f.original && cur.includes(f.original)) {
          const use = btn('Use this line', 'check', 'button small ghost');
          use.addEventListener('click', () => {
            setResume(getResume().replace(f.original, f.suggestion));
            const rev = getAssist(a.id).review;
            rev.fixes[i].applied = true;
            setAssist(a.id, { review: rev });
            toast('Changed. Download it as Word when you’re done, or update your PDF.');
            rerender();
          });
          li.append(use);
        }
        ul.append(li);
      });
      body.push(el('h3', 'Change these lines'), ul);
    }
    if (r.tailoring?.length) body.push(el('h3', 'Tailor it for this one'), guide(r.tailoring));
    const again = btn('Score it again', 'refresh', 'link-button');
    again.addEventListener('click', () => (setAssist(a.id, { review: null }), rerender()));
    body.push(again);
    return { lead: r.score >= 85 ? 'Your résumé is in good shape for this.' : 'A few changes will make it fit this listing.', body };
  }
  if (aiAvailable()) {
    body.push(
      aiButton('Tailor my résumé to this', 'review', async () => {
        if (getResume().trim().length < 80) throw new Error('Add your résumé text above first.');
        const read = getAssist(a.id).read;
        const target = read
          ? `${read.title} at ${read.organization}. ${read.eligibility.summary} Asks for: ${read.requirements.map((x) => x.item).join(', ')}. ${read.tips.join(' ')}`
          : `${a.title}${a.url ? ` (${a.url})` : ''}`;
        const { review } = await proPost('/api/pro/review', { kind: 'resume', text: getResume(), target, profile: profilePayload() });
        setAssist(a.id, { review: { score: review.score, headline: review.headline, fixes: review.fixes.slice(0, 4), tailoring: review.tailoring } });
        rerender();
      }),
    );
  }
  body.push(
    el('h3', isPro() ? 'Or do it yourself' : 'What to do', 'ws-sub'),
    guide(['Move the experience closest to this role to the top.', 'Use a few of the listing’s own words where they’re true for you.', 'Start each line with what you did and a number if you have one.', 'Keep it to one page and save it as a PDF with your name in the file name.']),
  );
  if (!isPro() && aiAvailable()) body.push(withPro('Internium scores your résumé against this listing and rewrites the lines that matter most. One click puts each change into your résumé.'));
  return { lead: 'Your résumé file and the text Internium reads, tailored to this listing.', body };
}

// ---- Step 3: write --------------------------------------------------------------------------

function templateEmail(a, s) {
  const p = getState().profile;
  const role = s.read?.title || a.title;
  const org = s.read?.organization || '[organization]';
  return {
    subject: `Application: ${role}`.slice(0, 140),
    body: `Hello,\n\nI’m ${p.level ? `a ${p.level.toLowerCase()} ` : 'a student '}${p.major ? `studying ${p.major} ` : ''}${p.school ? `at ${p.school}` : '[your school]'}, and I’d like to apply for the ${role} role at ${org}.\n\n[One sentence on why this organization, using something specific from the listing.]\n\n[Two sentences on the most relevant things you’ve done: a project, a job, a class.]\n\nMy résumé is attached. I’d be glad to talk at a time that suits you.\n\nThank you,\n${p.name || '[your name]'}`,
  };
}

function stepWrite(a, s) {
  const body = [];
  const qs = s.read?.questions || [];
  if (qs.length) {
    body.push(el('h3', 'Your answers, first drafts'));
    qs.forEach((q, i) => {
      const card = el('div', null, 'answer-card');
      card.append(el('h4', q.question));
      const t = el('textarea');
      t.rows = 6;
      t.value = s.answers?.[i] ?? q.draft;
      t.addEventListener('input', () => setAssist(a.id, { answers: { ...(getAssist(a.id).answers || {}), [i]: t.value } }));
      const c = btn('Copy', 'copy', 'button small ghost');
      c.addEventListener('click', () => copyText(t.value));
      card.append(t, c);
      body.push(card);
    });
  }
  if (s.email) {
    const preview = el('div', null, 'ws-email');
    preview.append(el('h3', 'Your email'), el('p', s.email.subject, 'ws-email-subject'), el('p', s.email.body, 'copy-text'));
    const edit = btn('Edit and send it', 'send', 'button small');
    edit.addEventListener('click', () => document.getElementById('ws-step-4')?.scrollIntoView({ behavior: 'smooth' }));
    const redo = btn('Start over', 'refresh', 'link-button');
    redo.addEventListener('click', () => (setAssist(a.id, { email: null }), rerender()));
    const row = el('div', null, 'row-actions');
    if (!s.submittedAt) row.append(edit, redo);
    if (row.childElementCount) preview.append(row);
    body.push(preview);
    return { lead: 'Answers and the email or cover note that goes with your application.', body };
  }
  if (aiAvailable()) {
    body.push(
      aiButton(s.apply?.method === 'online' ? 'Write my cover note' : 'Write my application email', 'email', async () => {
        const r = getAssist(a.id).read;
        const listing = {
          title: r?.title || a.title,
          organization: r?.organization || '',
          summary: r?.eligibility?.summary || '',
          requirements: (r?.requirements || []).map((x) => x.item),
          howToApply: getAssist(a.id).apply?.quote || '',
        };
        const { email } = await proPost('/api/pro/apply-email', { listing, profile: profilePayload(), resume: getResume() });
        setAssist(a.id, { email });
        rerender();
      }),
    );
  }
  const tmpl = btn('Start from a template', 'pen', 'button small ghost');
  tmpl.addEventListener('click', () => {
    setAssist(a.id, { email: templateEmail(a, getAssist(a.id)), wroteByHand: true });
    rerender();
  });
  body.push(
    el('h3', isPro() ? 'Or write it yourself' : 'What to write', 'ws-sub'),
    guide(['Answer each question the listing asks, in your own voice.', 'In the email or cover note: which role, why this place in one specific line, and two things you’ve done that fit.', 'Keep it under 200 words. Say your résumé is attached.']),
    tmpl,
  );
  if (!isPro() && aiAvailable()) body.push(withPro('Internium drafts every short answer and the email from your real profile and résumé. Nothing made up: gaps are left in [brackets] for you.'));
  return { lead: 'Answers and the email or cover note that goes with your application.', body };
}

// ---- Step 4: send ---------------------------------------------------------------------------

function markSubmitted(a, sent = {}) {
  const followUp = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  setAssist(a.id, { submittedAt: new Date().toISOString(), sentTo: sent.to || '', sentSubject: sent.subject || '', sentBody: sent.body || '', via: sent.via || '', threadId: sent.threadId || '' });
  updateApplication(a.id, {
    status: 'Applied',
    deadline: followUp,
    notes: `${a.notes ? a.notes + ' ' : ''}Applied ${shortDate(new Date())}${sent.to ? ` by email to ${sent.to}` : ''}. Follow up ${shortDate(followUp + 'T12:00:00')} if no reply.`.slice(0, 1000),
  });
  celebrate();
  openStep = 4;
  rerender();
  toast('Applied. Internium will remind you to follow up in a week.');
}

function stepSend(a, s) {
  const body = [];
  if (s.submittedAt || ['Applied', 'Interview', 'Offer'].includes(a.status)) {
    body.push(el('p', s.submittedAt ? `Sent ${shortDate(s.submittedAt)}${s.sentTo ? ` to ${s.sentTo}` : ''}${s.via === 'gmail' ? ' from your Gmail' : ''}.` : 'You marked this as applied.', 'ws-done-line'));
    return { lead: 'Done. Nice work.', body };
  }
  const method = s.apply?.method;
  const email = s.email || templateEmail(a, s);
  if (method === 'email') {
    body.push(
      mailEditor({
        to: s.apply?.email || '',
        subject: email.subject,
        body: email.body,
        hint: 'Read it once and make it yours. Fill in anything in [brackets] and attach your résumé.',
        sentLabel: 'I sent it myself',
        onChange: (m) => setAssist(a.id, { email: { subject: m.subject, body: m.body }, apply: { ...(getAssist(a.id).apply || {}), email: m.to } }),
        onSent: (m) => markSubmitted(a, m),
      }),
    );
    return { lead: gmailAvailable() ? 'Send it from your own Gmail with your résumé attached, or open it in your email app.' : 'Open it in your email app, attach your résumé and send.', body };
  }
  const form = s.apply?.url || a.url;
  if (method === 'online' || !method) {
    if (!method) body.push(el('p', 'Not sure how they take applications? Pick “Online form” or “By email” in step 1.', 'fine'));
    if (s.form) {
      body.push(filledForm(a, s));
      const done = btn('I submitted it', 'check', 'button foil');
      done.addEventListener('click', () => markSubmitted(a, { via: 'form' }));
      body.push(done);
      return { lead: 'Your answers for every field on their form, and how to send it.', body };
    }
    if (aiAvailable()) {
      const pasteBox = el('details', null, 'paste-toggle');
      pasteBox.append(el('summary', 'Form behind a login, or won’t load? Paste the form’s text'));
      const pasted = el('textarea');
      pasted.rows = 5;
      pasted.maxLength = 40000;
      pasted.placeholder = 'Open their application form, select everything on it, copy and paste it here.';
      pasteBox.append(pasted);
      const formLink = el('label', 'Link to their application form');
      const linkInput = Object.assign(el('input'), { type: 'url', value: s.apply?.url || a.url || '', placeholder: 'https://…' });
      formLink.append(linkInput);
      body.push(
        el('p', 'Internium reads exactly what their form asks, then drafts an answer for every field and a cover letter. You check it, then submit it yourself.', ''),
        formLink,
        aiButton('Fill out their form for me', 'form', async () => {
          const text = pasted.value.trim();
          const url = linkInput.value.trim();
          if (text.length < 80 && !safeLink(url)) throw new Error('Add the link to their form, or paste the form’s text.');
          const r = getAssist(a.id).read;
          const { form } = await proPost('/api/pro/form', {
            url: safeLink(url) ? url : '',
            text,
            listing: { title: r?.title || a.title, organization: r?.organization || '', summary: r?.eligibility?.summary || '' },
            profile: profilePayload(),
            resume: getResume(),
            email: getState().user?.email || '',
          });
          setAssist(a.id, { form });
          rerender();
          const you = form.fields.filter((f) => f.you && f.type !== 'file').length;
          toast(`${form.fields.length} fields read${you ? `, ${you} for you to answer` : ''}.`);
        }),
        pasteBox,
      );
      if (!isPro()) body.push(withPro('Internium reads every field on their form, drafts each answer and a cover letter you can download, and tells you exactly how to submit.'));
      body.push(el('h3', isPro() ? 'Or do it yourself' : 'What to do', 'ws-sub'));
    }
    if (safeLink(form)) {
      const open = externalLink('Open the application form', form, 'button');
      body.push(open);
    }
    const kit = el('div', null, 'ws-kit');
    kit.append(el('h3', 'Your copy kit'), el('p', 'Everything to paste into their form, in one place.', 'fine'));
    const p = getState().profile;
    const basics = [p.name, p.school, p.major, p.level].filter(Boolean).join(' · ');
    if (basics) kit.append(copyBlock('About you', basics));
    (s.read?.questions || []).forEach((q, i) => kit.append(copyBlock(q.question.slice(0, 90), s.answers?.[i] ?? q.draft)));
    if (s.email) kit.append(copyBlock('Cover note', s.email.body));
    if (kit.childElementCount > 2) body.push(kit);
    const done = btn('I submitted it', 'check', 'button foil');
    done.addEventListener('click', () => markSubmitted(a, { via: 'form' }));
    body.push(done);
    return { lead: 'Fill in their form with what you’ve prepared, then tell Internium it’s in.', body };
  }
  return { lead: '', body };
}

/** The student's copy of their form: every field, the drafted answer, and how to send it. */
function filledForm(a, s) {
  const f = s.form;
  const box = el('div', null, 'form-fill');
  const head = el('div', null, 'ff-head');
  const filled = f.fields.filter((x) => x.answer).length;
  const yours = f.fields.filter((x) => x.you && x.type !== 'file').length;
  const files = f.fields.filter((x) => x.type === 'file').length;
  head.append(
    el('h3', 'Their form, filled in'),
    el('p', f.source === 'exact' ? `These are the exact fields from their ${f.ats === 'greenhouse' ? 'Greenhouse' : ''} form, in order.` : 'Read from their form page. Check it matches what you see before you copy.', 'fine'),
  );
  const tally = el('div', null, 'ff-tally');
  tally.append(el('span', `${filled} drafted`, 'ok'), el('span', `${yours} only you`, yours ? 'you' : ''), el('span', `${files} file${files === 1 ? '' : 's'}`));
  head.append(tally);
  box.append(head);

  const save = (i, answer) => {
    const cur = getAssist(a.id).form;
    if (!cur?.fields[i]) return;
    cur.fields[i].answer = answer;
    setAssist(a.id, { form: cur });
  };
  const list = el('ol', null, 'ff-list');
  f.fields.forEach((field, i) => {
    const li = el('li', null, `ff-field ${field.you && field.type !== 'file' ? 'you' : ''} ${field.type === 'file' ? 'file' : ''}`);
    const top = el('div', null, 'ff-label');
    const label = el('strong', field.label);
    if (field.required) label.append(el('span', ' *', 'req'));
    top.append(label);
    if (field.you && field.type !== 'file') top.append(el('span', 'Only you', 'ff-badge'));
    li.append(top);
    if (field.type === 'file') {
      li.append(el('p', field.why, 'fine'));
    } else {
      let input;
      if ((field.type === 'select' || field.type === 'check') && field.options.length) {
        input = el('select');
        input.append(Object.assign(el('option', field.you ? 'Choose yourself' : 'Choose…'), { value: '' }));
        for (const o of field.options) input.append(Object.assign(el('option', o), { value: o }));
        input.value = field.answer;
        input.addEventListener('change', () => save(i, input.value));
      } else {
        input = el(field.type === 'long' ? 'textarea' : 'input');
        if (field.type === 'long') input.rows = Math.min(10, Math.max(3, Math.ceil(field.answer.length / 90)));
        input.value = field.answer;
        input.placeholder = field.you ? 'Answer this yourself' : '';
        input.addEventListener('input', () => save(i, input.value));
      }
      input.setAttribute('aria-label', field.label);
      const row = el('div', null, 'ff-input');
      const c = btn('Copy', 'copy', 'button small ghost');
      c.addEventListener('click', () => (input.value ? copyText(input.value) : toast('Nothing to copy yet.')));
      row.append(input, c);
      li.append(row);
      if (field.type === 'multi' && field.options.length) li.append(el('p', `Options: ${field.options.join(' · ')}`, 'fine'));
      if (field.you && field.why) li.append(el('p', field.why, 'fine'));
    }
    list.append(li);
  });
  box.append(list);

  if (f.coverLetter) {
    const cl = el('div', null, 'ff-cover');
    cl.append(el('h3', 'Cover letter'));
    const t = el('textarea');
    t.rows = 12;
    t.value = s.coverEdited ?? f.coverLetter;
    t.addEventListener('input', () => setAssist(a.id, { coverEdited: t.value }));
    const row = el('div', null, 'row-actions');
    const dl = btn('Download as Word', 'download', 'button small');
    dl.addEventListener('click', () => {
      if (/\[[^\]]{2,40}\]/.test(t.value)) return toast('Fill in the [brackets] first.');
      const name = (getState().profile.name || 'Cover letter').replace(/\s+/g, '-');
      downloadDocx(t.value, `${name}-Cover-Letter.docx`);
    });
    const cp = btn('Copy', 'copy', 'button small ghost');
    cp.addEventListener('click', () => copyText(t.value));
    row.append(dl, cp);
    cl.append(t, row);
    box.append(cl);
  }

  const how = el('div', null, 'ff-how');
  how.append(el('h3', 'How to submit it'));
  const ol = el('ol', null, 'ff-steps');
  for (const step of f.steps) ol.append(el('li', step));
  how.append(ol);
  const row = el('div', null, 'row-actions');
  if (safeLink(f.formUrl)) row.append(externalLink('Open their form', f.formUrl, 'button'));
  const all = btn('Copy all answers', 'copy', 'button ghost');
  all.addEventListener('click', () =>
    copyText(
      getAssist(a.id)
        .form.fields.filter((x) => x.type !== 'file')
        .map((x) => `${x.label}\n${x.answer || '(answer yourself)'}`)
        .join('\n\n'),
    ),
  );
  const again = btn('Read the form again', 'refresh', 'link-button');
  again.addEventListener('click', () => (setAssist(a.id, { form: null, coverEdited: undefined }), rerender()));
  row.append(all, again);
  how.append(row);
  box.append(how);
  return box;
}

// ---- Step 5: follow up --------------------------------------------------------------------

function stepFollow(a, s) {
  const body = [];
  if (!s.submittedAt && !['Applied', 'Interview', 'Offer'].includes(a.status)) {
    body.push(el('p', 'After you apply, Internium sets a date a week out and reminds you on Home.', 'fine'));
    return { lead: 'A short, polite follow-up after a week often gets the reply.', body };
  }
  if (s.repliedAt) {
    body.push(el('p', `They replied ${shortDate(s.repliedAt)}. Answer within a day or two.`, 'ws-done-line'));
    if (a.status === 'Applied') {
      const mv = btn('Move to Interview', 'mic', 'button small');
      mv.addEventListener('click', () => (updateApplication(a.id, { status: 'Interview' }), rerender()));
      const prac = el('a', 'Practice for the interview', 'button small ghost');
      prac.href = '#ai/interview';
      const row = el('div', null, 'row-actions');
      row.append(mv, prac);
      body.push(row);
    }
    return { lead: 'A reply. This is the part that counts.', body };
  }
  const d = daysUntil(a.deadline);
  body.push(el('p', d === null ? 'Follow up about a week after you applied.' : d > 0 ? `Follow up on ${shortDate(a.deadline + 'T12:00:00')}, in ${d} day${d === 1 ? '' : 's'}, if you haven’t heard back.` : 'It’s been a week. Time for a short follow-up.', ''));
  const replied = btn('They replied', 'mail', 'button small');
  replied.addEventListener('click', () => {
    setAssist(a.id, { repliedAt: new Date().toISOString() });
    updateApplication(a.id, { notes: `${a.notes ? a.notes + ' ' : ''}Replied ${shortDate(new Date())}.`.slice(0, 1000) });
    celebrate();
    rerender();
  });
  const row = el('div', null, 'row-actions');
  row.append(replied);
  if (gmailRepliesAvailable() && s.threadId) {
    // Sent from Gmail through Internium: look in that thread for an answer (asks Google once).
    const look = btn('Check Gmail for a reply', 'refresh', 'button small ghost');
    look.addEventListener('click', async () => {
      look.disabled = true;
      try {
        const [hit] = await checkReplies([{ id: a.id, threadId: s.threadId, sentAt: s.submittedAt }]);
        if (!hit) return toast('No reply yet. That’s normal in the first week or two.');
        setAssist(a.id, { repliedAt: hit.repliedAt });
        updateApplication(a.id, { notes: `${a.notes ? a.notes + ' ' : ''}Replied ${shortDate(hit.repliedAt)}.`.slice(0, 1000) });
        celebrate();
        rerender();
      } catch (e) {
        toast(e.message);
      } finally {
        look.disabled = false;
      }
    });
    row.append(look);
  }
  body.push(row);
  const box = el('div');
  const followEditor = (draft) =>
    box.replaceChildren(
      mailEditor({
        to: s.sentTo || s.apply?.email || '',
        subject: draft.subject.startsWith('Re:') ? draft.subject : `Re: ${s.sentSubject || draft.subject}`,
        body: draft.body,
        sentLabel: 'I sent it myself',
        onSent: () => {
          const next = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
          setAssist(a.id, { followups: (getAssist(a.id).followups || 0) + 1 });
          updateApplication(a.id, { deadline: next, notes: `${a.notes ? a.notes + ' ' : ''}Followed up ${shortDate(new Date())}.`.slice(0, 1000) });
          rerender();
          toast('Followed up. If there’s still nothing in two weeks, it’s fine to move on.');
        },
      }),
    );
  if (aiAvailable())
    body.push(
      aiButton('Write my follow-up', 'email', async () => {
        const r = getAssist(a.id).read;
        const { email } = await proPost('/api/pro/apply-email', {
          listing: { title: r?.title || a.title, organization: r?.organization || '' },
          profile: profilePayload(),
          resume: getResume(),
          kind: 'followup',
          previous: s.sentBody ? `Subject: ${s.sentSubject}\n\n${s.sentBody}` : '',
        });
        followEditor(email);
      }),
    );
  const tmpl = btn('Use a short template', 'pen', 'button small ghost');
  tmpl.addEventListener('click', () =>
    followEditor({
      subject: s.sentSubject || `Following up: ${a.title}`,
      body: `Hello,\n\nI applied for ${s.read?.title || a.title} on ${shortDate(s.submittedAt || new Date())} and wanted to check whether there’s any update, or anything else you need from me. I’m still very interested.\n\nThank you,\n${getState().profile.name || '[your name]'}`,
    }),
  );
  body.push(tmpl, box);
  return { lead: 'A short, polite follow-up after a week often gets the reply.', body };
}

// ---- Labs: the professor email flow ----------------------------------------------------------

function labSteps(a) {
  const sent = getOutreach(a.id);
  const wrap = el('div', null, 'ws-lab');
  const one = el('section', null, `ws-step ${sent ? 'done' : 'now'}`);
  const h1 = el('div', null, 'ws-step-head');
  h1.append(el('span', sent ? '' : '1', 'ws-num'), el('div'));
  if (sent) h1.firstChild.append(icon('check'));
  h1.lastChild.append(el('h2', 'Email the professor'), el('p', 'Labs rarely post openings. A short, specific email is how most students get in.', 'fine'));
  one.append(h1);
  if (sent) one.append(el('p', `Emailed ${shortDate(sent.at)}${sent.to ? ` to ${sent.to}` : ''}.`, 'ws-done-line'));
  else {
    const go = btn('Learn about the lab and write the email', 'sparkle', 'button');
    go.addEventListener('click', () => writeToProfessor({ id: a.id, title: a.title, url: a.url, pi: a.title.split(',')[0] }));
    one.append(go);
  }
  const two = el('section', null, `ws-step ${sent && !sent.repliedAt ? 'now' : sent?.repliedAt ? 'done' : ''}`);
  const h2 = el('div', null, 'ws-step-head');
  h2.append(el('span', '2', 'ws-num'), el('div'));
  h2.lastChild.append(el('h2', 'Follow up'), el('p', 'No reply in 10 days is normal. One polite follow-up is expected, and often gets the answer.', 'fine'));
  two.append(h2);
  if (sent && !sent.repliedAt) {
    const row = el('div', null, 'row-actions');
    const f = btn('Write a follow-up', 'mail', 'button');
    f.addEventListener('click', () => draftFollowUp(a));
    const r = btn('They replied', 'check', 'button ghost');
    r.addEventListener('click', () => {
      markReplied(a.id, true);
      celebrate();
      rerender();
    });
    row.append(f, r);
    two.append(row);
  } else if (sent?.repliedAt) two.append(el('p', `They replied ${shortDate(sent.repliedAt)}.`, 'ws-done-line'));
  wrap.append(one, two);
  return wrap;
}
