// The student pilot: joining from an invite link, "Was this useful?" after a result, and the feedback
// form that adds credits. The server side is lib/pilot.mjs.
import { $, el, toast, openDialog, closeDialog, celebrate, shortDate } from './ui.js';
import { icon } from './icons.js';
import { getState, accessToken } from './store.js';
import { proStatus, refreshStatus } from './pro.js';
import { signInDialog } from './profile.js';
import { inApp } from './platform.js';

const CODE_KEY = 'fieldwork-pilot-code'; // kept through signing in, which can leave the page
const pilot = () => proStatus().pilot || null;
const num = (n) => Number(n || 0).toLocaleString('en-US');

async function post(path, body) {
  const res = await fetch(`/api/pilot/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await accessToken()}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'That didn’t go through. Try again.'), { code: data.code });
  return data;
}
function button(text, className = 'button') {
  const b = el('button', text, className);
  b.type = 'button';
  return b;
}
const invite = {
  get() {
    try {
      return localStorage.getItem(CODE_KEY) || '';
    } catch {
      return '';
    }
  },
  set(code) {
    try {
      if (code) localStorage.setItem(CODE_KEY, code);
      else localStorage.removeItem(CODE_KEY);
    } catch {
      /* storage blocked */
    }
  },
};

// ---- Joining ---------------------------------------------------------------------------

/** Opened from an invite link (/?pilot=7F3A-90C2): remember the code and tidy the address. */
export function readInvite() {
  const params = new URLSearchParams(location.search);
  const code = (params.get('pilot') || '').slice(0, 40);
  if (!code) return;
  invite.set(code);
  params.delete('pilot');
  const rest = params.toString();
  history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
}

function inviteDialog() {
  const code = invite.get();
  if (!code || !getState().accounts) return;
  if (pilot()) return invite.set('');
  const { user } = getState();
  const body = openDialog('You’re invited to the Internium pilot', [
    'Use Internium’s Pro tools free: Local Scout, Connect, application help, reviews and the coach.',
    'In return, tell us what works and what doesn’t. There’s a short form along the way, and sending it gets you more credits.',
    'If you join, we’ll ask for your feedback here and may send you one email about it. The Internium team sees your answers, your email address and which tools you used, never your résumé, drafts or chats.',
  ]);
  const error = el('p', '', 'form-error');
  error.hidden = true;
  const go = button(user ? 'Join the pilot' : 'Sign in to join');
  const no = button('Not now', 'button ghost');
  go.addEventListener('click', async () => {
    if (!user) return signInDialog({ title: 'Create your account to join', why: 'Your pilot credits are kept with your account.', mode: 'signup' });
    go.disabled = true;
    try {
      await post('join', { code });
      invite.set('');
      await refreshStatus();
      closeDialog();
      const p = pilot();
      toast(p ? `You’re in. You have ${num(p.credits)} credits until ${shortDate(p.endsAt)}.` : 'You’re on the pilot’s list already. Thank you!');
      if (p) celebrate();
    } catch (e) {
      if (['code', 'full', 'closed'].includes(e.code)) invite.set('');
      error.textContent = e.message;
      error.hidden = false;
      go.disabled = false;
    }
  });
  no.addEventListener('click', () => {
    invite.set('');
    closeDialog();
  });
  const actions = el('div', null, 'form-actions pilot-join');
  actions.append(go, no);
  body.append(error, actions);
}

// ---- The feedback form -----------------------------------------------------------------

const MISSING = [
  ['very', 'Very disappointed'],
  ['somewhat', 'Somewhat disappointed'],
  ['not', 'Not disappointed'],
];
const PRICES = [
  ['none', 'I wouldn’t pay for it'],
  ['to10', 'Up to $10'],
  ['11to19', '$11 to $19'],
  ['20to25', '$20 to $25'],
  ['over25', 'More than $25'],
];

function choices(name, legend, options) {
  const set = el('fieldset', null, 'pilot-choices');
  set.append(el('legend', legend));
  for (const [value, label] of options) {
    const l = el('label');
    l.append(Object.assign(el('input'), { type: 'radio', name, value, required: true }), el('span', label));
    set.append(l);
  }
  return set;
}
function longAnswer(name, label) {
  const l = el('label', label);
  l.append(Object.assign(el('textarea'), { name, rows: 3, minLength: 10, maxLength: 2000, required: true }));
  return l;
}

export function feedbackDialog(message = '') {
  const p = pilot();
  if (!p) return openDialog('Thanks for wanting to help', ['This form is for students whose pilot is running. You can always write to info@internium.app.']);
  if (p.feedback) return openDialog('Thank you', ['You’ve already sent your feedback. If you think of something else, write to info@internium.app.']);
  const questions = inApp() ? 4 : 5;
  const body = openDialog('How is Internium working for you?', [
    ...(message ? [message] : []),
    `${questions} short questions, about 2 minutes.${p.bonus ? ` You get ${num(p.bonus)} more credits as soon as you send it.` : ''}`,
  ]);
  const form = el('form', null, 'stack pilot-form');
  const contact = el('label', null, 'pilot-check');
  contact.append(Object.assign(el('input'), { type: 'checkbox', name: 'contact' }), el('span', 'You may contact me about my answers'));
  const send = el('button', p.bonus ? `Send and get ${num(p.bonus)} credits` : 'Send', 'button');
  const error = el('p', '', 'form-error');
  error.hidden = true;
  form.append(
    choices('missing', 'How would you feel if you couldn’t use Internium anymore?', MISSING),
    longAnswer('best', 'What has helped you most?'),
    longAnswer('problem', 'What was confusing, or didn’t work?'),
    // The phone app never mentions prices (store rules).
    ...(inApp() ? [] : [choices('price', 'What would be a fair price per month for what you’ve been using?', PRICES)]),
    contact,
    error,
    send,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    send.disabled = true;
    try {
      const r = await post('feedback', { missing: f.get('missing'), best: f.get('best'), problem: f.get('problem'), price: f.get('price') || '', contact: f.get('contact') === 'on' });
      await refreshStatus();
      closeDialog();
      toast(r.added ? `Thank you! ${num(r.added)} credits added.` : 'Thank you! We read every answer.');
      if (r.added) celebrate();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      send.disabled = false;
    }
  });
  body.append(form);
}

/** The link in the email: /#feedback. */
function feedbackFromLink() {
  if (location.hash !== '#feedback') return;
  if (!getState().user) return signInDialog({ title: 'Sign in to give feedback', why: 'Use the account you joined the pilot with, so the credits go to the right place.' });
  history.replaceState(null, '', '#home');
  feedbackDialog();
}

// ---- Asking, without getting in the way ---------------------------------------------------

/** On Home: a reminder once they've used enough to have an opinion. */
function paintHome() {
  const box = $('home-pilot');
  if (!box) return;
  const p = pilot();
  box.hidden = !p || p.feedback || !(p.asked || p.credits < p.cap * 0.2);
  if (box.hidden) return;
  const text = el('div');
  text.append(el('h2', 'Tell us how it’s going'), el('p', `A few short questions about Internium.${p.bonus ? ` Answering them gets you ${num(p.bonus)} more credits.` : ''}`));
  const go = button('Give feedback');
  go.addEventListener('click', () => feedbackDialog());
  box.replaceChildren(icon('chat'), text, go);
}

/** For AI Studio's plan line: credits, the end date and the form. */
export function pilotLine() {
  const p = pilot();
  if (!p) return [];
  const nodes = [el('span', `Pilot: ${num(p.credits)} of ${num(p.cap)} credits left, until ${shortDate(p.endsAt)}`, 'plan-chip on')];
  if (!p.feedback) {
    const b = button(p.bonus ? `Give feedback, get ${num(p.bonus)} more` : 'Give feedback', 'link-button');
    b.addEventListener('click', () => feedbackDialog());
    nodes.push(b);
  }
  return nodes;
}

/** "Was this useful?" with a fresh result, once per tool. Returns null when there's nothing to ask. */
export function quickCard(tool, question) {
  const p = pilot();
  if (!p || p.rated.includes(tool)) return null;
  const card = el('section', null, 'pilot-quick card-surface');
  const row = el('div', null, 'row-actions');
  const yes = button('Yes', 'button small');
  const no = button('Not really', 'button small ghost');
  const skip = button('Skip', 'link-button');
  row.append(yes, no, skip);
  card.append(el('h3', question), row);
  skip.addEventListener('click', () => card.remove());
  const answer = (useful) => {
    const form = el('form', null, 'stack');
    const note = Object.assign(el('textarea'), { rows: 2, maxLength: 1000 });
    const label = el('label', useful ? 'What was good about it? (optional)' : 'What was missing or wrong? (optional)');
    const send = el('button', 'Send', 'button small');
    label.append(note);
    form.append(label, send);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      send.disabled = true;
      try {
        await post('quick', { tool, useful, note: note.value });
        card.replaceChildren(el('p', 'Thank you. That helps.'));
        refreshStatus();
      } catch (err) {
        toast(err.message);
        send.disabled = false;
      }
    });
    row.replaceWith(form);
    note.focus();
  };
  yes.addEventListener('click', () => answer(true));
  no.addEventListener('click', () => answer(false));
  return card;
}

/** Call once at the start; call the returned function when the account and plan are known. */
export function initPilot() {
  window.addEventListener('fieldwork:plan', paintHome);
  // Out of credits, and the form would add more.
  window.addEventListener('fieldwork:pilot-limit', (e) => feedbackDialog(e.detail));
  window.addEventListener('hashchange', feedbackFromLink);
  return () => {
    paintHome();
    if (location.hash === '#feedback') feedbackFromLink();
    else inviteDialog();
  };
}
