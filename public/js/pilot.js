// The student pilot: joining (invite links, the pop-up and the Pilot card on the Plans page), "Was this
// useful?" after a result, and the feedback form that adds credits. The server side is lib/pilot.mjs.
import { $, el, toast, openDialog, closeDialog, celebrate, shortDate } from './ui.js';
import { icon } from './icons.js';
import { getState, accessToken } from './store.js';
import { proStatus, refreshStatus, isPro } from './pro.js';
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
// Three ways in: an invite link (joins as soon as they have an account), the pop-up a visitor sees
// while the pilot on the site has room, and the Pilot card on the Plans page (where new accounts land).

const JOIN_KEY = 'fieldwork-pilot-join'; // "open": they chose to join the pilot on the site, then signed up
const OFFER_KEY = 'fieldwork-pilot-offer'; // when they last said "Not now" to the pop-up
const WELCOME_KEY = 'fieldwork-pilot-welcome'; // new accounts already taken to the Plans page
const OFFER_AGAIN_MS = 3 * 86400000;
const NEW_ACCOUNT_MS = 30 * 60000;
let spots = null; // the pilot on the site: { open, left, credits, bonus, days }
let offered = false; // the pop-up shows at most once per visit
let joining = false;

const stored = (k) => {
  try {
    return localStorage.getItem(k) || '';
  } catch {
    return '';
  }
};
const store = (k, v) => {
  try {
    if (v) localStorage.setItem(k, v);
    else localStorage.removeItem(k);
  } catch {
    /* storage blocked */
  }
};
// Pro from a subscription, a school or a preview code: the pilot has nothing more to give them.
const hasPro = () => isPro() && !pilot();

async function loadSpots(fresh = false) {
  if (spots && !fresh) return spots;
  try {
    const r = await fetch('/api/pilot/open');
    spots = r.ok ? await r.json() : { open: false, left: 0 };
  } catch {
    spots = { open: false, left: 0 };
  }
  return spots;
}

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

/** How the pilot works, for the pop-up and the invite. */
function howItWorks(s) {
  const steps = [
    'Create a free account and join. No card, nothing to cancel.',
    s?.credits && s?.days
      ? `Use every Pro tool for ${s.days} days with ${num(s.credits)} AI credits: Local Scout, Connect, application help, reviews and the coach.`
      : 'Use every Pro tool free: Local Scout, Connect, application help, reviews and the coach.',
    s?.bonus ? `Tell us what works in 5 short questions, and get ${num(s.bonus)} more credits.` : 'Tell us what works in 5 short questions.',
  ];
  const list = el('ol', null, 'pilot-steps');
  list.append(...steps.map((t) => el('li', t)));
  return list;
}
const PRIVACY = 'We’ll ask for your feedback here and may send you one email about it. The Internium team sees your answers, your email address and which tools you used, never your résumé, drafts or chats.';

/** Join now: with the invite code, or the pilot on the site. */
async function join(body) {
  if (joining) return;
  joining = true;
  try {
    await post('join', body);
    invite.set('');
    store(JOIN_KEY, '');
    await refreshStatus();
    closeDialog();
    const p = pilot();
    toast(p ? `You’re in the pilot. You have ${num(p.credits)} credits until ${shortDate(p.endsAt)}.` : 'You’re on the pilot’s list already. Thank you!');
    if (p) celebrate();
  } catch (e) {
    if (['code', 'full', 'closed', 'paid'].includes(e.code)) invite.set(''), store(JOIN_KEY, '');
    toast(e.message);
  } finally {
    joining = false;
    loadSpots(true).then(paintCard);
  }
}

/** Join, or first create an account and then join. */
export function joinPilot(body = { open: true }) {
  if (getState().user) return join(body);
  if (body.open) store(JOIN_KEY, String(Date.now()));
  signInDialog({ title: 'Create your account to join the pilot', why: 'Your pilot credits are kept with your account. You join as soon as it’s ready.', mode: 'signup' });
}

/** An invite link: joins straight away when signed in, otherwise asks them to make an account first. */
function invited() {
  const code = invite.get();
  if (!code || !getState().accounts) return false;
  if (pilot() || hasPro()) {
    invite.set('');
    return false;
  }
  if (getState().user) {
    join({ code });
    return true;
  }
  const body = openDialog('You’re invited to the Internium pilot', ['Use Internium’s Pro tools free, and tell us what works.']);
  const go = button('Create my account and join');
  const have = button('I have an account', 'button ghost');
  const no = button('Not now', 'link-button');
  go.addEventListener('click', () => signInDialog({ title: 'Create your account to join', why: 'You join the pilot as soon as your account is ready.', mode: 'signup' }));
  have.addEventListener('click', () => signInDialog({ title: 'Sign in to join the pilot', why: 'You join the pilot as soon as you’re signed in.' }));
  no.addEventListener('click', () => {
    invite.set('');
    closeDialog();
  });
  const actions = el('div', null, 'form-actions pilot-join');
  actions.append(go, have, no);
  body.append(howItWorks(null), el('p', PRIVACY, 'fine'), actions);
  return true;
}

/** The pop-up a visitor sees while the pilot on the site has room. Not in the phone app. */
async function offer() {
  if (offered || inApp() || !getState().accounts || pilot() || hasPro() || $('dialog').open) return;
  if (Date.now() - Number(stored(OFFER_KEY) || 0) < OFFER_AGAIN_MS) return;
  const s = await loadSpots();
  if (!s.open || offered || pilot() || hasPro() || $('dialog').open) return;
  offered = true;
  const body = openDialog('Join the Internium pilot, free', ['We’re giving a small group of students Internium’s Pro tools free, in return for honest feedback.']);
  body.querySelector('h2')?.before(el('span', spotsText(s), 'pilot-spots'));
  const go = button('Join the pilot free');
  const no = button('Not now', 'button ghost');
  go.addEventListener('click', () => joinPilot({ open: true }));
  no.addEventListener('click', () => {
    store(OFFER_KEY, String(Date.now()));
    closeDialog();
  });
  const actions = el('div', null, 'form-actions pilot-join');
  actions.append(go, no);
  body.append(el('h3', 'How it works'), howItWorks(s), el('p', PRIVACY, 'fine'), actions);
}
const spotsText = (s) => `${num(s.left)} ${s.left === 1 ? 'spot' : 'spots'} left`;

/** A brand-new account, while the pilot has room: show them the Plans page with the Pilot card. */
async function welcome() {
  const { user } = getState();
  if (!user || inApp() || pilot() || hasPro()) return false;
  const made = Date.parse(user.created_at || '');
  const seen = stored(WELCOME_KEY).split(',');
  if (!(Date.now() - made < NEW_ACCOUNT_MS) || seen.includes(user.id)) return false;
  store(WELCOME_KEY, [...seen.filter(Boolean).slice(-20), user.id].join(','));
  const s = await loadSpots(true);
  if (!s.open) return false;
  offered = true;
  closeDialog();
  location.hash = '#plans';
  $('plan-pilot')?.classList.add('is-picked');
  toast(`Welcome to Internium. Pick the free pilot while it has ${spotsText(s)}.`);
  return true;
}

/** The Pilot card on the Plans page: open to join, or what they have if they're in. */
export async function paintCard() {
  const card = $('plan-pilot');
  if (!card) return;
  const p = pilot();
  const s = p ? spots || { open: false } : await loadSpots();
  const show = !inApp() && (!!p || (s.open && !hasPro()));
  card.hidden = !show;
  card.closest('.plans')?.classList.toggle('has-pilot', show);
  if (!show) return;
  const head = el('h3', 'Pilot');
  head.append(el('span', p ? 'You’re in' : 'Free', 'tag'));
  const price = el('p', null, 'price');
  price.append(el('strong', '$0'), el('span', p ? `until ${shortDate(p.endsAt)}` : `for ${s.days} days`));
  const nodes = [head, price];
  if (p) {
    nodes.push(el('p', `${num(p.credits)} of ${num(p.cap)} credits left. Every Pro tool is on.`, 'plan-lead'));
    if (!p.feedback) {
      const b = button(p.bonus ? `Give feedback, get ${num(p.bonus)} more credits` : 'Give feedback');
      b.addEventListener('click', () => feedbackDialog());
      nodes.push(b);
    }
  } else {
    const list = el('ul');
    list.append(
      el('li', `${num(s.credits)} AI credits for ${s.days} days: every Pro tool, including Local Scout and Connect`),
      el('li', s.bonus ? `${num(s.bonus)} more credits when you tell us what works (5 short questions)` : 'Tell us what works in 5 short questions'),
      el('li', 'No card and nothing to cancel. Afterwards you’re on Free, unless you choose Pro'),
    );
    const go = button('Join the pilot free');
    go.addEventListener('click', () => joinPilot({ open: true }));
    nodes.push(el('span', spotsText(s), 'pilot-spots'), el('p', 'Pro, free, for a small group of students who tell us what works.', 'plan-lead'), list, go, el('p', PRIVACY, 'fine'));
  }
  card.replaceChildren(...nodes);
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
  window.addEventListener('fieldwork:plan', () => {
    paintHome();
    paintCard();
  });
  // Out of credits, and the form would add more.
  window.addEventListener('fieldwork:pilot-limit', (e) => feedbackDialog(e.detail));
  window.addEventListener('hashchange', () => {
    feedbackFromLink();
    if (location.hash.startsWith('#plans')) paintCard();
  });
  return async () => {
    paintHome();
    paintCard();
    if (location.hash === '#feedback') return feedbackFromLink();
    if (invited()) return;
    // They chose to join the pilot on the site, then made an account (within a day).
    if (getState().user && Date.now() - Number(stored(JOIN_KEY) || 0) < 86400000) return joinPilot({ open: true });
    if (await welcome()) return;
    setTimeout(offer, 2500);
  };
}
