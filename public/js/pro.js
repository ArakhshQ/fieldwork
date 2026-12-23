// Pro: plan status and credits, lab briefings and professor emails.
//
// Access is a Pro preview code (saved on this device) today, and a signed-in
// subscription once billing is live. Drafts open in the student's own Gmail or
// Outlook; Internium never sends email itself.
import { inApp } from './platform.js';
import { scheduleTrialOffer } from './trial-offer.js';
import { hideOffer } from './offer.js';
import { noteTool, toolName, outcome } from './visit.js';
import { $, el, toast, openDialog, closeDialog, externalLink, shortDate } from './ui.js';
import { mailEditor } from './mail-editor.js';
import { getState, getResume, getOutreach, setOutreach, track, updateApplication, accessToken } from './store.js';
import { celebrate } from './ui.js';
import { openOfferSheet, renderReceipt } from './offer-sheet.js';
import { onMoment } from './moments.js';

const CODE_KEY = 'fieldwork-pro-code';
let config = { ai: false, preview: false, checkout: null };
let status = { plan: null, remaining: null };

const getCode = () => {
  try {
    return localStorage.getItem(CODE_KEY) || '';
  } catch {
    return '';
  }
};

async function proHeaders() {
  const h = { 'Content-Type': 'application/json' };
  const code = getCode();
  if (code) h['X-Pro-Code'] = code;
  const token = await accessToken();
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

export async function refreshStatus() {
  try {
    status = await fetch('/api/pro/status', { headers: await proHeaders() }).then((r) => r.json());
  } catch {
    status = { plan: null, remaining: null };
  }
  // The whole page wears the plan: silver glass on Free, gold on Pro, diamond on Diamond (style.css).
  document.body.dataset.tier = tier();
  paintPlans();
  trialNotice();
  window.dispatchEvent(new CustomEvent('fieldwork:plan'));
  return status;
}

/** The free trial on the website: the offer window (trial-offer.js), and a reminder on the trial's last day. */
function trialNotice() {
  if (inApp()) return; // store rules: no prices or buy buttons in the phone app
  const t = status.trial;
  // The free-trial line at the top of the page is only for someone who can still start a trial.
  if (!config.checkout || isPro() || !status.trialOffer || t) hideOffer();
  if (t?.endsAt) return trialEnding(t);
  // The offer: to anyone who hasn't had Pro, once, after they got real use out of the site.
  scheduleTrialOffer(() => !!config.checkout && !isPro() && !!status.trialOffer && !status.trial);
  deadlineNudge();
}

let nudging = false;
/** A saved deadline two weeks away or less: the week pass, said once per listing and once per visit. */
function deadlineNudge() {
  if (nudging) return;
  nudging = true;
  const stop = onMoment(({ kind, id, title, days }) => {
    if (kind !== 'deadline' || !id || !title || !(days >= 1) || isPro() || !config.checkout?.plans?.includes('week')) return;
    const key = `fieldwork-deadline-nudge:${id}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch {
      return;
    }
    stop();
    const name = title.length > 46 ? `${title.slice(0, 44).trim()}…` : title;
    setTimeout(() => toast(`Your ${name} deadline is ${days === 1 ? 'tomorrow' : `in ${days} days`}. One week of Pro: $6.99.`, { label: 'See the week pass', onClick: () => openOfferSheet({ from: 'deadline', prefer: 'week', item: { title } }) }), 1200);
  });
}

/** In the last 24 hours of a trial, once: when the card will be charged, and where to cancel. */
function trialEnding(t) {
  const left = new Date(t.endsAt).valueOf() - Date.now();
  if (t.cancelled || !(left > 0 && left < 86400000) || $('dialog')?.open) return;
  const key = `fieldwork-trial-last:${t.endsAt}`;
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
  } catch {
    return;
  }
  const ends = new Date(t.endsAt).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const body = openDialog('Your free trial ends soon', [
    `Your Pro trial ends ${ends}. Then your card is charged $19.99 for your first month, and you get 1,000 AI credits a month. To stop it, cancel on the Billing page before then.`,
  ]);
  body.closest('dialog').classList.add('trial-dialog');
  const keep = el('button', 'Keep Pro', 'button');
  keep.type = 'button';
  keep.addEventListener('click', () => closeDialog());
  const manage = el('a', 'Billing page', 'button ghost');
  manage.href = '#plans/billing';
  manage.addEventListener('click', () => closeDialog());
  const actions = el('div', null, 'form-actions');
  actions.append(keep, manage);
  body.append(actions);
}

export const isPro = () => status.plan === 'pro' || status.plan === 'preview';
export const proStatus = () => status;
/** 'free', 'pro' or 'diamond'. */
export const tier = () => (status.tier === 'diamond' ? 'diamond' : isPro() ? 'pro' : 'free');
/** Free Connect searches this month: { left, of }, or null before the server has answered. */
export const freeConnect = () => (status.connect && typeof status.connect.left === 'number' ? status.connect : null);
export const aiAvailable = () => !!config.ai;
/** When credits come back, as a sentence to add, or '' for the pilot (they don't). */
export const refillText = () => (status.pilot || status.trial || status.pass ? '' : ' They refill on the 1st.');
/** Credits left this month (pilot: in all), or null when unknown. */
export const creditsLeft = () => (typeof status.remaining?.credits === 'number' ? status.remaining.credits : null);
/** What one use of a tool costs in credits. */
export const creditCost = (action) => status.costs?.[action] ?? null;
/** Headers that carry Pro access (preview code or session). */
export { proHeaders };
export const planLabel = () => (status.pilot ? 'Pilot' : status.trial ? 'Free trial' : status.pass ? 'Week pass' : status.tier === 'diamond' ? 'Diamond' : status.plan === 'pro' ? 'Pro' : status.plan === 'preview' ? 'Pro preview' : 'Free');

/** True when Pro tools can run; otherwise shows the upgrade dialog and returns false. */
export async function ensurePro(title = 'This is a Pro tool') {
  if (!config.ai) {
    upsell(title);
    return false;
  }
  if (!isPro()) await refreshStatus();
  if (!isPro()) {
    upsell(title);
    return false;
  }
  return true;
}

function paintPlans() {
  const tag = $('pro-tag');
  if (!tag) return;
  if (isPro()) {
    tag.textContent = status.pilot ? 'On with the pilot' : status.trial ? 'Free trial' : status.pass ? 'Week pass' : status.plan === 'preview' ? 'Preview active' : 'Active';
    const r = status.remaining;
    $('pro-note').textContent =
      r && typeof r.credits === 'number'
        ? `${r.credits.toLocaleString()} of ${r.cap.toLocaleString()} credits left${
            status.pilot
              ? ` in the pilot, until ${shortDate(status.pilot.endsAt)}.`
              : status.pass
                ? ` in your week pass, until ${shortDate(status.pass.endsAt)}.`
                : status.trial
                ? ` in your free trial. ${status.trial.cancelled ? `Pro ends on ${shortDate(status.trial.endsAt)}; you won’t be charged.` : `Your plan starts on ${shortDate(status.trial.endsAt)} unless you cancel.`}`
                : ' this month. They refill on the 1st.'
          }`
        : 'Pro is active on this device.';
  } else {
    tag.textContent = config.checkout ? (config.checkout.mode === 'test' ? 'Test mode' : 'Available') : 'Coming soon';
    $('pro-note').textContent = 'Secure checkout by Stripe. Cancel anytime: Pro stays on until the end of the period you paid for. Payments aren’t refunded.';
  }
  $('preview-code').hidden = !config.preview || status.plan === 'pro';
}

export function previewCodeDialog() {
  const body = openDialog('Pro preview code', ['Enter the code you were given. It’s saved on this device only.']);
  const form = el('form', null, 'stack');
  const label = el('label', 'Code');
  const input = el('input');
  input.autocomplete = 'off';
  input.required = true;
  input.value = getCode();
  label.append(input);
  const save = el('button', 'Save code', 'button');
  const remove = el('button', 'Remove code', 'link-button');
  remove.type = 'button';
  const actions = el('div', null, 'form-actions');
  actions.append(save, remove);
  form.append(label, actions);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      localStorage.setItem(CODE_KEY, input.value.trim());
    } catch {
      /* storage blocked */
    }
    await refreshStatus();
    if (status.plan === 'preview') {
      closeDialog();
      toast('Pro preview is on.');
    } else {
      form.querySelector('.form-error')?.remove();
      form.append(el('p', 'That code didn’t work. Check it and try again.', 'form-error'));
    }
  });
  remove.addEventListener('click', async () => {
    localStorage.removeItem(CODE_KEY);
    await refreshStatus();
    closeDialog();
    toast('Preview code removed.');
  });
  body.append(form);
  input.focus();
}

function upsell(title) {
  if (inApp()) {
    // Store rules: no prices or buy buttons in the app. Pro from the website works here.
    openDialog(title, ['This is a Pro tool. If you have Internium Pro, sign in with the same account and it’s on here too.']);
    return;
  }
  const body = openDialog(title, []);
  const shell = body.closest('dialog');
  shell.classList.add('upsell-dialog');
  // The shared dialog is reused (sign-in, codes): take the Pro look off when this one closes.
  shell.addEventListener('close', () => shell.classList.remove('upsell-dialog'), { once: true });
  // The seal: Pro's one mark. Then what it does, in plain lines.
  const seal = el('span', null, 'ds-seal upsell-seal');
  seal.setAttribute('aria-hidden', 'true');
  body.prepend(seal);
  body.append(el('p', 'Pro does the applying work with you. You check everything before it’s sent.', 'upsell-lead'));
  const list = el('ul', null, 'upsell-list');
  for (const line of ['Application forms filled in, with a cover letter', 'Your résumé rewritten for each listing', 'Emails to professors and employers, and the follow-ups', 'Interview practice and a coach who knows your plan']) list.append(el('li', line));
  body.append(list);
  const actions = el('div', null, 'form-actions');
  if (config.checkout) {
    const a = el('a', 'Get Pro for $19.99 a month', 'button');
    a.href = '#plans/monthly';
    a.addEventListener('click', () => closeDialog());
    const see = el('a', 'See plans', 'button ghost');
    see.href = '#plans';
    see.addEventListener('click', () => closeDialog());
    if (status.trialOffer) {
      // A first plan can start with 3 free days: that comes first, with its terms beside it.
      const tryIt = el('a', 'Try it free for 3 days', 'button');
      tryIt.href = '#plans/trial';
      tryIt.addEventListener('click', () => closeDialog());
      actions.append(tryIt, see);
      body.append(el('p', '$0 today, with 150 AI credits. Then $19.99 a month unless you cancel first. Card needed.', 'upsell-terms'), renderReceipt());
    } else actions.append(a, see);
  } else {
    body.append(el('p', 'Pro opens soon.', 'fine'));
  }
  if (config.preview) {
    const b = el('button', 'I have a preview code', 'link-button');
    b.type = 'button';
    b.addEventListener('click', previewCodeDialog);
    actions.append(b);
  }
  body.append(actions);
  if (config.checkout?.plans?.includes('week')) {
    const w = el('a', 'Need it for one deadline? 7 days of Pro for $6.99. One payment, no renewal.', 'upsell-week');
    w.href = '#plans/week';
    w.addEventListener('click', () => closeDialog());
    body.append(w);
  }
  if (config.checkout) {
    // Not ready to add a card: something real to try first.
    const p = el('p', null, 'upsell-free');
    const free = el('a', 'Check your résumé free');
    free.href = '/resume-check';
    p.append(document.createTextNode('Not ready? '), free, document.createTextNode(' and see what it can do.'));
    body.append(p);
  }
}

function afterUse(data) {
  if (data && (typeof data.remaining === 'number' || typeof data.freeLeft === 'number')) refreshStatus();
}

export async function proPost(path, payload) {
  const res = await fetch(path, { method: 'POST', headers: await proHeaders(), body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  noteTool(toolName(path), outcome(res.status, data.code));
  if (!res.ok) {
    if (data.code === 'pro_required') upsell('This is a Pro tool');
    throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { code: data.code });
  }
  afterUse(data);
  return data;
}

/** POST and read a server-sent event stream; onText gets each piece of text, onEvent every other update. */
export async function proStream(path, payload, onText = () => {}, onEvent = () => {}, extraHeaders = {}) {
  const res = await fetch(path, { method: 'POST', headers: { ...(await proHeaders()), ...extraHeaders }, body: JSON.stringify(payload) });
  if (res.ok) noteTool(toolName(path));
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    noteTool(toolName(path), outcome(res.status, data.code));
    if (data.code === 'pro_required') upsell('This is a Pro tool');
    throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { code: data.code });
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let done = null;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    buffer += decoder.decode(value, { stream: true });
    let i;
    while ((i = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, i).replace(/^data: ?/, '');
      buffer = buffer.slice(i + 2);
      let evt;
      try {
        evt = JSON.parse(chunk);
      } catch {
        continue;
      }
      if (evt.t) onText(evt.t);
      else if (evt.stage) onEvent(evt);
      if (evt.error) {
        refreshStatus();
        throw new Error(evt.error);
      }
      if (evt.done) done = evt;
    }
  }
  afterUse(done);
  return done;
}

export const profilePayload = () => {
  const p = getState().profile;
  return { name: p.name, school: p.school, level: p.level, major: p.major, interests: p.interests, available: p.available, city: p.city, state: p.state };
};

export const workspacePayload = () => {
  const { saved, applications } = getState();
  return {
    saved: saved.slice(0, 25).map((s) => `${s.title}${s.host ? ` (${s.host})` : ''}`),
    applications: applications.slice(0, 25).map((a) => ({ title: a.title, status: a.status, deadline: a.deadline })),
  };
};

function section(title, ...children) {
  const s = el('section', null, 'brief-section');
  s.append(el('h3', title), ...children);
  return s;
}

function emailEditor(container, lab, draft, { to, onSent, regenerate }) {
  container.replaceChildren(
    mailEditor({
      to,
      subject: draft.subject,
      body: draft.body,
      toPlaceholder: 'Professor’s email',
      hint: 'Read it once and make it yours. Replace anything in [brackets]. Attach your résumé before sending.',
      regenerate,
      sentLabel: 'I sent it myself: remind me to follow up',
      onSent: ({ to: t, subject, body }) => onSent({ to: t, subject, body }),
    }),
  );
}

function loading(container, text) {
  const p = el('p', text, 'status loading-line');
  container.replaceChildren(p);
}

/** Entry point from a lab card. */
export async function writeToProfessor(lab) {
  if (!(await ensurePro('Write to this professor'))) return;
  const body = openDialog(lab.pi ? `Write to ${lab.pi}` : 'Write to this professor', []);
  body.closest('dialog').classList.add('wide');
  const resume = getResume();
  const brief = el('div', null, 'brief');
  const mail = el('div', null, 'mail');
  body.append(brief, mail);
  if (!resume || !getState().profile.major)
    body.insertBefore(
      Object.assign(el('p', null, 'notice-inline'), {
        textContent: 'Tip: add your field and paste your résumé in Profile. Drafts are much better with them.',
      }),
      brief,
    );
  loading(brief, 'Reading the lab’s grant, recent papers and website. This takes about 20 seconds.');
  let result;
  try {
    result = await proPost('/api/pro/briefing', { labId: lab.id, profile: profilePayload(), resume });
  } catch (e) {
    brief.replaceChildren(el('p', e.message, 'form-error'));
    if (e.code === 'pro_required') upsell('Write to this professor');
    return;
  }
  const b = result.briefing;
  const nodes = [section('What the lab studies', el('p', b.summary))];
  if (b.projects.length) {
    const ul = el('ul');
    for (const p of b.projects) {
      const li = el('li');
      li.append(el('strong', p.title), document.createTextNode(p.plain ? ` ${p.plain}` : ''));
      ul.append(li);
    }
    nodes.push(section('Current projects', ul));
  }
  if (b.studentWork) nodes.push(section('What a student might do', el('p', b.studentWork)));
  if (b.fit) nodes.push(section('How you fit', el('p', b.fit)));
  if (b.questions.length) {
    const ul = el('ul');
    for (const q of b.questions) ul.append(el('li', q));
    nodes.push(section('Good questions to ask', ul));
  }
  const where = el('div', null, 'brief-links');
  if (result.labUrl) where.append(externalLink('Lab website', result.labUrl));
  where.append(externalLink('Grant record', lab.url));
  for (const p of result.papers.slice(0, 3)) if (p.url) where.append(externalLink(`${p.title.slice(0, 60)}${p.title.length > 60 ? '…' : ''} (${p.year || ''})`, p.url));
  nodes.push(where);
  if (b.unclear) nodes.push(el('p', `Not certain: ${b.unclear}`, 'fine'));
  const to = result.emails[0]?.email || '';
  nodes.push(
    el(
      'p',
      to
        ? `Email found on ${new URL(result.emails[0].sourceUrl).hostname}: ${to}. Double-check it on the lab’s page.`
        : 'We couldn’t find their email on a public page. Check the lab website or the university directory.',
      'fine',
    ),
  );
  const write = el('button', 'Write my email', 'button');
  write.type = 'button';
  nodes.push(write);
  brief.replaceChildren(...nodes);

  const draft = async () => {
    write.disabled = true;
    loading(mail, 'Writing your email…');
    mail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const { email, remaining } = await proPost('/api/pro/email', {
        labId: lab.id,
        briefing: b,
        profile: profilePayload(),
        resume,
      });
      emailEditor(mail, lab, email, {
        to,
        regenerate: draft,
        onSent: (sentMail) => {
          setOutreach(lab.id, { ...sentMail, briefing: b, labTitle: lab.title, pi: lab.pi, institution: lab.institution });
          const followUp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
          const result2 = track({ id: lab.id, title: `${lab.pi}, ${lab.institution}`, url: lab.url });
          updateApplication(lab.id, {
            status: 'Applied',
            deadline: followUp,
            notes: `Emailed ${shortDate(new Date())}${sentMail.to ? ` to ${sentMail.to}` : ''}. Follow up if no reply by ${shortDate(followUp)}.`,
          });
          closeDialog();
          celebrate();
          toast(result2 === 'full' ? 'Applications is full.' : 'Sent! Added to Applications with a follow-up countdown.');
        },
      });
      if (typeof remaining === 'number') status.remaining = { ...(status.remaining || {}), email: remaining };
      // proPost refreshed the plan counts already.
    } catch (e) {
      mail.replaceChildren(el('p', e.message, 'form-error'));
    } finally {
      write.disabled = false;
    }
  };
  write.addEventListener('click', draft);
}

/** Follow-up from the Applications board, for labs the student emailed through Internium. */
export async function draftFollowUp(app) {
  const sent = getOutreach(app.id);
  if (!sent) {
    toast('We only have follow-ups for emails written here.');
    return;
  }
  if (!(await ensurePro('Follow up with this professor'))) return;
  const body = openDialog(`Follow up with ${sent.pi || 'the professor'}`, []);
  body.closest('dialog').classList.add('wide');
  const mail = el('div', null, 'mail');
  body.append(mail);
  loading(mail, 'Writing a short follow-up…');
  try {
    const { email } = await proPost('/api/pro/email', {
      labId: app.id,
      briefing: sent.briefing || {},
      profile: profilePayload(),
      resume: getResume(),
      kind: 'followup',
      previous: `Subject: ${sent.subject}\n\n${sent.body}`,
    });
    emailEditor(mail, null, { subject: email.subject.startsWith('Re:') ? email.subject : `Re: ${sent.subject}`, body: email.body }, {
      to: sent.to,
      regenerate: () => draftFollowUp(app),
      onSent: () => {
        const next = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
        updateApplication(app.id, {
          deadline: next,
          notes: `${app.notes ? app.notes + ' ' : ''}Followed up ${shortDate(new Date())}.`.slice(0, 1000),
        });
        closeDialog();
        toast('Noted. If there’s still no reply in two weeks, it’s fine to move on.');
      },
    });
  } catch (e) {
    mail.replaceChildren(el('p', e.message, 'form-error'));
  }
}

export function hasOutreach(id) {
  return !!getOutreach(id);
}

export async function initPro(c) {
  config = { ai: false, preview: false, checkout: null, ...(c || {}) };
  $('preview-code')?.addEventListener('click', previewCodeDialog);
  paintPlans();
  if (config.ai) await refreshStatus();
}
