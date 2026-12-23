// Connect (Pro): "Who do you want to meet?" → real researchers from public records, why each one
// fits, a personal first email (sent from the student's Gmail when connected), and a small tracker
// that reminds them to follow up. Everything shown about a person comes from the server's public
// sources; emails are only ones printed on the person's own page, and a LinkedIn profile is shown
// only when the name and the school both match (lib/profiles.mjs).
import { el, toast, shortDate, externalLink, celebrate, reducedMotion } from './ui.js';
import { icon } from './icons.js';
import { getResume, getState } from './store.js';
import { signInDialog } from './profile.js';
import { mailEditor } from './mail-editor.js';
import { openDraftCoach } from './draft-coach.js';
import { creditCost, creditsLeft, ensurePro, proPost, profilePayload, isPro, freeConnect } from './pro.js';
import { personPhoto } from './person-photo.js';
import { heroArt } from './studio-glyphs.js';

const KEY = 'fieldwork-connections';
const LAST = 'fieldwork-connect-last';
const HISTORY = 'fieldwork-connect-history'; // the last few searches with their results, on this device
const FOLLOW_UP_DAYS = 10;
const EXAMPLES = [
  'A neuroscience professor at my school who takes undergraduates',
  'Someone at Boston University doing climate policy research I could ask for advice',
  'Machine learning researchers in New York working on healthcare',
  'A mentor in marine biology anywhere in California',
];
const PURPOSE = { research: 'to join their research', advice: 'for advice', mentor: 'for mentoring', collaborate: 'to work together' };

const load = (k, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? fallback;
  } catch {
    return fallback;
  }
};
const store = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full or blocked */
  }
};
const connections = () => (Array.isArray(load(KEY, [])) ? load(KEY, []) : []);
const saveConnections = (list) => {
  store(KEY, list.slice(0, 100));
  window.dispatchEvent(new Event('fieldwork:connections'));
};
function upsert(person, patch = {}) {
  const list = connections();
  const i = list.findIndex((c) => c.id === person.id);
  const base = i >= 0 ? list[i] : { ...person, status: 'saved', savedAt: new Date().toISOString() };
  const next = { ...base, ...patch };
  if (i >= 0) list[i] = next;
  else list.unshift(next);
  saveConnections(list);
  return next;
}
const daysSince = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : 0);

const isDue = (c) => c.status === 'emailed' && !c.followedUpAt && daysSince(c.emailedAt) >= FOLLOW_UP_DAYS;
/** For Home: who to follow up with, and how many people were written to and replied. */
export function connectionSummary() {
  const list = connections();
  return { due: list.filter(isDue), sent: list.filter((c) => c.emailedAt).length, replied: list.filter((c) => c.repliedAt).length };
}

function btn(text, iconName, className = 'button') {
  const b = el('button', null, className);
  b.type = 'button';
  if (iconName) b.append(icon(iconName));
  b.append(el('span', text));
  return b;
}
function errorBox(message) {
  const box = el('div', null, 'error-box');
  box.append(icon('x'), el('span', message));
  return box;
}
function loadingCard(text) {
  const c = el('div', null, 'loading-card');
  c.append(el('span', null, 'dots'), el('p', text));
  return c;
}

const PROFILE_NAMES = { linkedin: 'LinkedIn', scholar: 'Google Scholar', x: 'X', bluesky: 'Bluesky', github: 'GitHub', researchgate: 'ResearchGate' };
const linkedIn = (p) => (p.profiles || []).find((x) => x.kind === 'linkedin') || null;
/** What the coach should know about who this goes to. */
const aboutPerson = (p, purpose) =>
  `To ${p.name}, ${p.institution}, ${PURPOSE[purpose] || 'to connect'}. ${p.why || ''} Their recent work: ${(p.papers || []).map((x) => x.title).join('; ')}`;
const hasBrackets = (s) => /\[[^\]]{2,40}\]/.test(s);

/** Keep a draft with the person, so opening it again is instant and costs nothing. */
function keepDraft(person, draft) {
  person.draft = draft;
  const last = load(LAST, null);
  const mine = last?.people?.find((x) => x.id === person.id);
  if (mine) {
    mine.draft = draft;
    store(LAST, last);
  }
  const list = connections();
  const saved = list.find((x) => x.id === person.id);
  if (saved) {
    saved.draft = draft;
    store(KEY, list); // quietly: redrawing the tracker would close the message being edited
  }
}

/** LinkedIn: copy the note, open their profile, paste. Internium never signs in to LinkedIn. */
function linkedInBox(person, draft, { followup, purpose, onSent, onEdit }) {
  const box = el('div', null, 'connect-li');
  const known = linkedIn(person);
  const url = known?.url || '';
  const copyAndOpen = (label, area, className) => {
    const a = externalLink('', url, className);
    a.append(icon('copy'), el('span', label));
    a.addEventListener('click', (e) => {
      if (hasBrackets(area.value)) {
        e.preventDefault();
        area.focus();
        return toast('Fill in the [brackets] first.');
      }
      navigator.clipboard?.writeText(area.value).then(
        () => toast('Copied. Paste it on LinkedIn.'),
        () => toast('Couldn’t copy it. Select the text and copy it yourself.'),
      );
    });
    return a;
  };
  const area = (label, value, rows, max) => {
    const t = Object.assign(el('textarea'), { rows, value, maxLength: max });
    const l = el('label', null, 'field');
    const name = el('span', label, 'field-label');
    l.append(name, t);
    if (max <= 300) {
      const count = el('span', '', 'fine');
      const paint = () => (count.textContent = `${t.value.length} of ${max} characters`);
      t.addEventListener('input', paint);
      paint();
      l.append(count);
    }
    box.append(l);
    return t;
  };
  const open = 'open their LinkedIn';
  let note = null;
  let msg = null;
  if (!followup && draft.linkedin?.note) {
    note = area('1. Send this note when you press Connect', draft.linkedin.note, 3, 200);
    note.addEventListener('input', () => onEdit({ ...draft, linkedin: Object.assign(draft.linkedin, { note: note.value }) }));
    box.append(copyAndOpen(`Copy and ${open}`, note, 'button'));
  }
  if (draft.linkedin?.message) {
    msg = area(followup ? 'Your follow-up message' : '2. When they accept, send this', draft.linkedin.message, 5, 1200);
    msg.addEventListener('input', () => onEdit({ ...draft, linkedin: Object.assign(draft.linkedin, { message: msg.value }) }));
    box.append(copyAndOpen(`Copy and ${open}`, msg, followup ? 'button' : 'button ghost small'));
  }
  if (!followup) box.append(el('p', 'Free LinkedIn accounts only get a few notes a month. If yours run out, connect without a note and send the second message later.', 'fine'));
  const coach = btn('Edit with coach', 'chat', 'button ghost coach-edit');
  coach.addEventListener('click', () =>
    openDraftCoach({
      parts: [note && { key: 'note', label: 'Note with your request', value: note.value, max: 200, rows: 4 }, msg && { key: 'message', label: followup ? 'Follow-up message' : 'Message after they accept', value: msg.value, max: 1200, rows: 8 }].filter(Boolean),
      about: `On LinkedIn. ${aboutPerson(person, purpose)}`,
      doneLabel: 'Use these messages',
      onDone: (v) => {
        for (const [t, value] of [[note, v.note], [msg, v.message]])
          if (t) {
            t.value = value;
            t.dispatchEvent(new Event('input', { bubbles: true }));
          }
      },
    }),
  );
  box.prepend(coach);
  const done = btn(followup ? 'I sent it' : 'I sent it: remind me to follow up', 'check', 'link-button');
  done.addEventListener('click', () => onSent({ via: 'linkedin', to: '', subject: '', body: [...box.querySelectorAll('textarea')].at(-1)?.value || '' }));
  box.append(done);
  return box;
}

function showDraft(slot, person, purpose, draft, { kind, onDone }) {
  const followup = kind === 'followup';
  const onSent = (m) => {
    const now = new Date().toISOString();
    const channel = m.via === 'linkedin' ? 'linkedin' : 'email';
    upsert(person, followup ? { status: 'emailed', followedUpAt: now } : { status: 'emailed', emailedAt: now, channel, to: m.to, subject: m.subject, body: m.body, threadId: m.threadId || '', purpose });
    slot.replaceChildren(el('p', followup ? 'Follow-up sent. Good on you for following up.' : `Sent. It’s in Your connections, and we’ll remind you to follow up in ${FOLLOW_UP_DAYS} days if they haven’t replied.`, 'success-line'));
    celebrate();
    onDone?.();
  };
  const onEdit = (d) => !followup && keepDraft(person, d);
  const mail = mailEditor({
    to: person.to || person.emails?.[0]?.email || '',
    subject: followup && person.subject ? `Re: ${person.subject.replace(/^Re:\s*/i, '')}` : draft.email.subject,
    body: draft.email.body,
    toPlaceholder: 'Their email',
    hint: `Read it once and make it yours. Replace anything in [brackets].${purpose === 'research' && !followup ? ' Attach your résumé.' : ''}`,
    onChange: (m) => onEdit({ ...draft, email: Object.assign(draft.email, { subject: m.subject, body: m.body }) }),
    about: aboutPerson(person, purpose),
    regenerate: () => writeTo(slot, person, purpose, { kind, onDone, fresh: true }),
    sentLabel: 'I sent it myself: remind me to follow up',
    onSent,
  });
  // The way that can reach them goes first; the other one is a click away.
  // The LinkedIn version only when we found their profile.
  const li = linkedIn(person) && (draft.linkedin?.note || draft.linkedin?.message) ? linkedInBox(person, draft, { followup, purpose, onSent, onEdit }) : null;
  const mailFirst = !li || (followup ? person.channel !== 'linkedin' : !!(person.to || person.emails?.length));
  const other = (title, node) => {
    const d = el('details', null, 'connect-other');
    d.append(el('summary', title), node);
    return d;
  };
  if (!li) slot.replaceChildren(mail);
  else if (mailFirst) slot.replaceChildren(mail, other('Reach them on LinkedIn instead', li));
  else slot.replaceChildren(li, other('Send an email instead', mail));
}

/** Writes an email and a LinkedIn version in one go, then shows the one that can reach them. */
async function writeTo(slot, person, purpose, { kind = 'first', onDone, fresh = false } = {}) {
  const followup = kind === 'followup';
  if (!followup && !fresh && person.draft?.email) {
    // Already open: close it, or open it again as they left it.
    if (slot.querySelector('textarea')) {
      slot.hidden = !slot.hidden;
      return true;
    }
    slot.hidden = false;
    showDraft(slot, person, purpose, person.draft, { kind, onDone });
    return true;
  }
  if (!(await ensurePro(followup ? 'Write a follow-up' : 'Write to this person'))) return false;
  slot.hidden = false;
  slot.replaceChildren(loadingCard(followup ? 'Writing a short follow-up…' : `Writing your message to ${person.name}…`));
  try {
    const { email, linkedin } = await proPost('/api/pro/connect-email', {
      person: { name: person.name, institution: person.institution, papers: person.papers, why: person.why },
      purpose,
      kind,
      previous: followup ? person.body || '' : '',
      profile: profilePayload(),
      resume: getResume(),
    });
    const draft = { email, linkedin };
    if (!followup) keepDraft(person, draft);
    showDraft(slot, person, purpose, draft, { kind, onDone });
    return true;
  } catch (e) {
    slot.replaceChildren(errorBox(e.message));
    return false;
  }
}

function personCard(p, purpose) {
  const card = el('article', null, 'connect-card card-surface');
  const main = el('div', null, 'connect-main');
  const side = el('div', null, 'connect-side');
  card.append(main, side);
  const head = el('div', null, 'connect-head');
  // Their photo, only from their own page at their university, where it's labelled with their name.
  const who = el('div', null, 'connect-who');
  who.append(el('h3', p.name), el('p', [p.institution, p.city].filter(Boolean).join(' · '), 'connect-meta'));
  head.append(...(p.page ? [personPhoto({ name: p.name, org: p.institution, page: p.page, orcid: p.orcid }, { onFound: (d) => card.found?.(d) })] : []), who);
  main.append(head);
  if (p.why) main.append(el('p', p.why, 'connect-why'));
  if (p.ask) {
    const ask = el('p', null, 'connect-ask');
    ask.append(el('strong', 'You could ask: '), document.createTextNode(p.ask));
    main.append(ask);
  }
  if (p.papers?.length) {
    const ul = el('ul', null, 'connect-papers');
    for (const x of p.papers) {
      const li = el('li');
      li.append(x.url ? externalLink(x.title, x.url) : el('span', x.title), el('span', ` ${x.year || ''}`, 'fine'));
      ul.append(li);
    }
    const label = el('p', 'Their recent work', 'connect-label');
    side.append(label, ul);
  }
  const links = el('div', null, 'connect-links');
  // Their email and LinkedIn, only when we found them; nothing is said about what we didn't find.
  const emailLine = el('p', null, 'connect-email-line');
  const paintEmail = () => {
    emailLine.replaceChildren();
    emailLine.hidden = !p.emails?.length;
    if (!p.emails?.length) return;
    emailLine.append(el('span', 'Email ', 'person-contact-label'));
    for (const [i, e] of p.emails.entries()) {
      const a = el('a', e.email, 'person-email');
      a.href = `mailto:${e.email}`;
      emailLine.append(...(i ? [document.createTextNode(', ')] : []), a);
    }
  };
  const paintLinks = () => {
    links.replaceChildren();
    const li = linkedIn(p);
    if (li) links.append(externalLink('LinkedIn', li.url, 'link-button'));
    for (const x of p.profiles || []) if (x.kind !== 'linkedin' && PROFILE_NAMES[x.kind]) links.append(externalLink(PROFILE_NAMES[x.kind], x.url, 'link-button'));
    if (p.page) links.append(externalLink('Their page', p.page, 'link-button'));
    links.append(externalLink('All publications', p.profile, 'link-button'));
  };
  paintEmail();
  paintLinks();
  side.append(emailLine, links);
  // Reading their page for the photo can turn up an email or LinkedIn the search missed.
  card.found = (d) => {
    if (!p.emails?.length && d.email?.address) (p.emails = [{ email: d.email.address, sourceUrl: d.email.from }]), paintEmail();
    if (!linkedIn(p) && d.linkedin) (p.profiles = [{ kind: 'linkedin', url: d.linkedin, from: 'page' }, ...(p.profiles || [])]), paintLinks();
  };
  const actions = el('div', null, 'row-actions');
  const write = btn(p.draft ? 'Open my message' : 'Write my message', 'mail', 'button');
  const save = btn('Save', 'bookmark', 'button ghost');
  const paintSave = () => {
    const saved = connections().some((c) => c.id === p.id);
    save.querySelector('span:last-child').textContent = saved ? 'Saved' : 'Save';
    save.disabled = saved;
  };
  paintSave();
  save.addEventListener('click', () => {
    upsert(p, { purpose });
    paintSave();
    toast(`${p.name} is in Your connections.`);
  });
  const slot = el('div', null, 'connect-mail');
  slot.hidden = true;
  card.write = async () => {
    write.disabled = true;
    const ok = await writeTo(slot, p, purpose, { onDone: paintSave });
    write.disabled = false;
    if (ok) write.querySelector('span:last-child').textContent = 'Open my message';
    return ok;
  };
  write.addEventListener('click', card.write);
  actions.append(write, save);
  main.append(actions);
  card.append(slot);
  return card;
}

function renderResults(right, data) {
  const { plan, people, tips } = data;
  const top = el('div', null, 'connect-summary');
  top.append(el('p', `${plan.summary || plan.topic}${PURPOSE[plan.purpose] ? `, ${PURPOSE[plan.purpose]}` : ''}`, 'connect-plan'));
  const chips = el('ul', null, 'connect-chips');
  for (const s of plan.schools.length ? plan.schools : ['Anywhere in the US']) chips.append(el('li', s));
  top.append(chips);
  if (plan.missing?.length) top.append(el('p', `We couldn’t find ${plan.missing.join(', ')} in the research records, so it isn’t included.`, 'fine'));
  top.append(el('p', `${people.length} ${people.length === 1 ? 'person' : 'people'} who published on this recently. Found in public research records (OpenAlex), checked against their own pages.`, 'fine'));
  const list = el('div', null, 'connect-results');
  const cards = people.map((p) => personCard(p, plan.purpose));
  list.append(...cards);
  const nodes = [top, list];
  // One press and every message is written. Each one is still read and sent by the student.
  const todo = () => people.filter((p) => !p.draft).length;
  if (todo() > 1) {
    const all = btn('', 'sparkle', 'button');
    const text = all.querySelector('span:last-child');
    const label = () => {
      const each = creditCost('email') || 10;
      text.textContent = `Write to all ${todo()} for me (${todo() * each} credits)`;
      row.hidden = todo() < 2;
    };
    const row = el('div', null, 'connect-all');
    row.append(all, el('span', 'You read each one before it goes out.', 'fine'));
    label();
    all.addEventListener('click', async () => {
      if (!(await ensurePro('Write to everyone'))) return;
      const each = creditCost('email') || 10;
      const left = creditsLeft();
      if (left !== null && left < todo() * each) return toast(`That needs ${todo() * each} credits and you have ${left}. Write to the best ones first.`);
      all.disabled = true;
      const waiting = cards.filter((_, i) => !people[i].draft);
      const total = waiting.length;
      let done = 0;
      let failed = 0;
      const paint = () => (text.textContent = `Writing… ${done} of ${total} ready`);
      paint();
      const worker = async () => {
        for (let card = waiting.shift(); card; card = waiting.shift()) {
          if (await card.write()) done++;
          else failed++;
          paint();
        }
      };
      await Promise.all([worker(), worker()]);
      all.disabled = false;
      label();
      toast(failed ? `${done} of ${total} messages are ready. Try the others again.` : 'All your messages are ready. Read each one, then send it.');
    });
    nodes.splice(1, 0, row);
  }
  if (tips?.length) {
    const t = el('section', null, 'result-section');
    const h = el('h3');
    h.append(icon('sparkle'), el('span', 'Before you write'));
    const ul = el('ul', null, 'nice-list');
    for (const x of tips) ul.append(el('li', x));
    t.append(h, ul);
    nodes.push(t);
  }
  right.replaceChildren(...nodes);
}

function tracker() {
  const box = el('details', null, 'connect-tracker card-surface');
  box.open = connections().some(isDue);
  const summary = el('summary');
  const paint = () => {
    const list = connections();
    const due = list.filter(isDue).length;
    box.hidden = !list.length;
    // The pipeline at a glance: saved, written to, waiting on a follow-up, replied.
    const pipe = el('ol', null, 'cx-pipe');
    const stages = [
      ['Saved', list.filter((c) => c.status === 'saved').length],
      ['Written to', list.filter((c) => c.status === 'emailed' && !isDue(c)).length],
      ['Follow up', due],
      ['Replied', list.filter((c) => c.status === 'replied').length],
    ];
    for (const [name, n] of stages) {
      const li = el('li', null, n ? 'on' : '');
      li.append(el('span', String(n), 'cx-n'), el('span', name, 'cx-name'));
      pipe.append(li);
    }
    summary.replaceChildren(icon('people'), el('strong', 'Your connections'), el('span', String(list.length), 'count'), ...(due ? [el('span', `${due} to follow up`, 'connect-status due')] : []), pipe);
    box.replaceChildren(summary);
    if (!list.length) return;
    const ul = el('ul', null, 'connect-list');
    for (const c of list) {
      const li = el('li');
      const due = isDue(c);
      const status =
        c.status === 'replied' ? `Replied ${shortDate(c.repliedAt)}` : c.status === 'emailed' ? (due ? 'Follow up now' : `${c.channel === 'linkedin' ? 'Messaged' : 'Emailed'} ${shortDate(c.followedUpAt || c.emailedAt)}`) : 'Saved';
      const top = el('div', null, 'connect-row');
      top.append(el('strong', c.name), el('span', status, `connect-status ${c.status}${due ? ' due' : ''}`));
      li.append(top, el('span', c.institution, 'fine'));
      const row = el('div', null, 'row-actions');
      const slot = el('div', null, 'connect-mail');
      slot.hidden = true;
      if (c.status === 'saved') {
        const w = btn(c.draft ? 'Open my message' : 'Write my message', 'mail', 'button small');
        w.addEventListener('click', () => writeTo(slot, c, c.purpose || 'research', { onDone: paint }));
        row.append(w);
      }
      if (c.status === 'emailed') {
        const r = btn('They replied', 'check', 'button small');
        r.addEventListener('click', () => {
          upsert(c, { status: 'replied', repliedAt: new Date().toISOString() });
          celebrate();
          paint();
        });
        row.append(r);
        if (!c.followedUpAt && daysSince(c.emailedAt) >= 5) {
          const f = btn('Write follow-up', 'refresh', 'button small ghost');
          f.addEventListener('click', () => writeTo(slot, c, c.purpose || 'research', { kind: 'followup', onDone: paint }));
          row.append(f);
        }
      }
      const rm = btn('Remove', null, 'link-button');
      rm.addEventListener('click', () => {
        saveConnections(connections().filter((x) => x.id !== c.id));
        paint();
      });
      row.append(rm);
      li.append(row, slot);
      ul.append(li);
    }
    box.append(ul);
  };
  window.addEventListener('fieldwork:connections', paint);
  paint();
  return box;
}

// ---- Opening Connect from Home ------------------------------------------------------------------
const HANDOFF = 'fieldwork-connect-ask';
let start = null; // fills in the open Connect page and starts the search
/** Open Connect with this sentence and start looking. */
export function openConnectFor(text) {
  try {
    sessionStorage.setItem(HANDOFF, String(text).slice(0, 600));
  } catch {
    /* storage blocked: Connect opens empty */
  }
  if (location.hash === '#ai/connect') connectHandoff();
  else location.hash = '#ai/connect';
}
export function connectHandoff() {
  let text = '';
  try {
    text = sessionStorage.getItem(HANDOFF) || '';
    sessionStorage.removeItem(HANDOFF);
  } catch {
    return;
  }
  if (text) start?.(text);
}

/** The search on top with results below; at the side, the searches you've run and the people you've saved. */
export function buildConnect({ chipSlot } = {}) {
  const wrap = el('div', null, 'tool-body connect with-side');
  const hero = el('form', null, 'connect-hero');
  const title = el('div', null, 'connect-hero-title');
  const back = el('a', 'AI Studio', 'back-link');
  back.href = '#ai';
  back.prepend(icon('arrow', 'icon flip'));
  title.append(el('p', 'Connect', 'eyebrow-line'), el('h1', 'Meet the people doing the work.'));
  const lead = el('p', 'Find professors and researchers working on what you care about, see why each one fits you, and write to them well.', 'connect-hero-lead');
  const chips = el('div', null, 'connect-ideas');
  const ask = Object.assign(el('input'), { id: 'connect-ask', maxLength: 600, autocomplete: 'off', placeholder: 'e.g. A cancer biology professor at Emory who takes undergraduates' });
  for (const x of EXAMPLES) {
    const c = el('button', x, 'connect-idea');
    c.type = 'button';
    c.addEventListener('click', () => {
      ask.value = x;
      ask.focus();
    });
    chips.append(c);
  }
  const label = el('label', 'Who do you want to meet?', 'connect-hero-label');
  label.htmlFor = 'connect-ask';
  const go = btn('Find people', 'arrow', 'button');
  go.type = 'submit';
  const row = el('div', null, 'connect-search');
  // The box, with the mic sitting inside its right end so the two read as one control at every width.
  const field = el('div', null, 'connect-field');
  field.append(ask);
  row.append(field);
  // Say it instead of typing it: the browser turns speech into the words in the box. Nothing is sent until Find people.
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (Speech) {
    const mic = el('button', null, 'connect-mic');
    mic.type = 'button';
    mic.append(icon('mic'));
    mic.setAttribute('aria-label', 'Say who you want to meet');
    mic.title = 'Say it instead of typing';
    let rec = null;
    mic.addEventListener('click', () => {
      if (rec) return rec.stop();
      rec = new Speech();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.onresult = (e) => (ask.value = [...e.results].map((r) => r[0].transcript).join(' ').slice(0, 600));
      rec.onerror = () => toast('The microphone didn’t pick that up. Try again, or type it.');
      rec.onend = () => {
        rec = null;
        mic.classList.remove('on');
        ask.focus();
      };
      mic.classList.add('on');
      rec.start();
    });
    field.classList.add('has-mic');
    field.append(mic);
  }
  row.append(go);
  const foot = el('div', null, 'connect-hero-foot');
  const freeLine = el('p', '2 free searches a month with a free account.', 'fine connect-free-line');
  const paintFree = () => (freeLine.hidden = isPro());
  window.addEventListener('fieldwork:plan', paintFree);
  paintFree();
  foot.append(freeLine, ...(chipSlot ? [chipSlot] : []));
  hero.append(heroArt('constellation'), back, title, lead, label, row, chips, foot);

  const right = el('div', null, 'tool-result');
  const last = load(LAST, null);
  if (last?.people?.length) renderResults(right, last);
  else {
    const e = el('div', null, 'empty-result');
    e.append(icon('people', 'icon big-icon'), el('h3', 'Your results show up here'), el('p', 'Real people, why each one fits you, and how to reach them.'));
    right.append(e);
  }

  // The side: free searches left, the searches you've run, the people you've saved.
  const side = el('aside', null, 'connect-side');
  const meter = el('div', null, 'side-meter');
  const recent = el('div', null, 'side-recent');
  const history = () => (Array.isArray(load(HISTORY, [])) ? load(HISTORY, []) : []).filter((h) => h?.ask && h.data?.people);
  const paintMeter = () => {
    const f = freeConnect();
    meter.hidden = isPro() || !f;
    if (meter.hidden) return;
    const used = Math.max(0, f.of - f.left);
    const bar = el('span', null, 'side-meter-bar');
    bar.style.setProperty('--used', String(f.of ? used / f.of : 0));
    const head = el('p', null, 'side-meter-head');
    head.append(el('span', 'Searches'), el('em', 'Free'));
    const count = el('p', null, 'side-meter-count');
    count.append(el('strong', String(used)), document.createTextNode(` / ${f.of}`));
    meter.replaceChildren(head, count, bar);
  };
  const paintRecent = () => {
    const list = history();
    recent.hidden = !list.length;
    if (!list.length) return;
    const ul = el('ul');
    for (const h of list) {
      const b = el('button', null, 'recent-item');
      b.type = 'button';
      b.append(el('strong', h.ask), el('span', `${h.data.people.length} ${h.data.people.length === 1 ? 'person' : 'people'}`));
      b.addEventListener('click', () => {
        ask.value = h.ask;
        store(LAST, h.data);
        renderResults(right, h.data);
        right.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      });
      const li = el('li');
      li.append(b);
      ul.append(li);
    }
    const head = el('div', null, 'recent-head');
    head.append(el('h2', 'Recent searches'));
    recent.replaceChildren(head, ul);
  };
  window.addEventListener('fieldwork:plan', paintMeter);
  paintMeter();
  paintRecent();

  let running = false;
  hero.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ask.value.trim();
    if (text.length < 8) return toast('Tell us who you’re looking for, in a sentence.');
    if (running) return;
    // Every account has a few free searches a month; after that, and for everything else here, it's Pro.
    if (!isPro()) {
      if (!getState().user) return signInDialog({ title: 'Sign in to find people', why: 'Every Internium account gets 2 free Connect searches a month.' });
      const f = freeConnect();
      if (f && f.left <= 0 && !(await ensurePro('You’ve used your free searches this month'))) return;
    }
    running = true;
    go.disabled = true;
    right.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    right.replaceChildren(loadingCard('Reading recent research records, ranking who fits you, and finding their pages and LinkedIn… (about 40 seconds)'));
    try {
      const data = await proPost('/api/pro/connect', { ask: text, profile: profilePayload(), resume: getResume() });
      const kept = { plan: data.plan, people: data.people, tips: data.tips };
      store(LAST, kept);
      store(HISTORY, [{ ask: text, at: Date.now(), data: kept }, ...history().filter((h) => h.ask.toLowerCase() !== text.toLowerCase())].slice(0, 6));
      paintRecent();
      renderResults(right, data);
      right.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    } catch (e) {
      right.replaceChildren(errorBox(e.message));
    } finally {
      running = false;
      go.disabled = false;
    }
  });
  // People or results from another device.
  window.addEventListener('fieldwork:synced', (e) => {
    if (e.detail.includes('connections')) window.dispatchEvent(new Event('fieldwork:connections'));
    const s = e.detail.includes('connect-last') && !running && load(LAST, null);
    if (s?.people?.length) renderResults(right, s);
  });
  start = (text) => {
    ask.value = text;
    hero.requestSubmit();
  };
  side.append(meter, recent, tracker());
  const main = el('div', null, 'connect-main');
  main.append(hero, right);
  wrap.append(side, main);
  return wrap;
}
