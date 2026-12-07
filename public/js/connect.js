// Connect (Pro): "Who do you want to meet?" → real researchers from public records, why each one
// fits, a personal first email (sent from the student's Gmail when connected), and a small tracker
// that reminds them to follow up. Everything shown about a person comes from the server's public
// sources; emails are only ones printed on the person's own page.
import { el, toast, shortDate, externalLink, celebrate } from './ui.js';
import { icon } from './icons.js';
import { getResume } from './store.js';
import { mailEditor } from './mail-editor.js';
import { ensurePro, proPost, profilePayload } from './pro.js';

const KEY = 'fieldwork-connections';
const LAST = 'fieldwork-connect-last';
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

/** The email area under a person: draft → editor (Gmail send when connected) → tracked. */
async function writeEmail(slot, person, purpose, { kind = 'first', onDone } = {}) {
  if (!(await ensurePro(kind === 'followup' ? 'Write a follow-up' : 'Write to this person'))) return;
  slot.hidden = false;
  slot.replaceChildren(loadingCard(kind === 'followup' ? 'Writing a short follow-up…' : `Writing your email to ${person.name}…`));
  try {
    const { email } = await proPost('/api/pro/connect-email', {
      person: { name: person.name, institution: person.institution, papers: person.papers, why: person.why },
      purpose,
      kind,
      previous: kind === 'followup' ? person.body || '' : '',
      profile: profilePayload(),
      resume: getResume(),
    });
    slot.replaceChildren(
      mailEditor({
        to: person.to || person.emails?.[0]?.email || '',
        subject: kind === 'followup' && person.subject ? `Re: ${person.subject.replace(/^Re:\s*/i, '')}` : email.subject,
        body: email.body,
        toPlaceholder: person.emails?.length ? 'Their email' : 'Their email (check their page)',
        hint: `Read it once and make it yours. Replace anything in [brackets].${purpose === 'research' ? ' Attach your résumé.' : ''}`,
        regenerate: () => writeEmail(slot, person, purpose, { kind, onDone }),
        sentLabel: 'I sent it myself: remind me to follow up',
        onSent: (m) => {
          const patch =
            kind === 'followup'
              ? { status: 'emailed', followedUpAt: new Date().toISOString() }
              : { status: 'emailed', emailedAt: new Date().toISOString(), to: m.to, subject: m.subject, body: m.body, threadId: m.threadId || '', purpose };
          upsert(person, patch);
          slot.replaceChildren(el('p', kind === 'followup' ? 'Follow-up sent. Good on you for following up; most replies come after one.' : `Sent. It’s in Your connections, and we’ll remind you to follow up in ${FOLLOW_UP_DAYS} days if they haven’t replied.`, 'success-line'));
          celebrate();
          onDone?.();
        },
      }),
    );
  } catch (e) {
    slot.replaceChildren(errorBox(e.message));
  }
}

function personCard(p, purpose) {
  const card = el('article', null, 'connect-card card-surface');
  const head = el('div', null, 'connect-head');
  head.append(el('h3', p.name), el('p', [p.institution, p.city].filter(Boolean).join(' · '), 'connect-meta'));
  card.append(head);
  if (p.why) card.append(el('p', p.why, 'connect-why'));
  if (p.ask) {
    const ask = el('p', null, 'connect-ask');
    ask.append(el('strong', 'You could ask: '), document.createTextNode(p.ask));
    card.append(ask);
  }
  if (p.papers?.length) {
    const ul = el('ul', null, 'connect-papers');
    for (const x of p.papers) {
      const li = el('li');
      li.append(x.url ? externalLink(x.title, x.url) : el('span', x.title), el('span', ` ${x.year || ''}`, 'fine'));
      ul.append(li);
    }
    const label = el('p', 'Their recent work', 'connect-label');
    card.append(label, ul);
  }
  const links = el('div', null, 'connect-links');
  if (p.page) links.append(externalLink('Their page', p.page, 'link-button'));
  links.append(externalLink('All publications', p.profile, 'link-button'));
  card.append(links);
  card.append(
    el(
      'p',
      p.emails?.length ? `Public email: ${p.emails.map((e) => e.email).join(', ')} (from their own page)` : 'No public email on their page. Open their page for a contact link, or ask your department.',
      p.emails?.length ? 'connect-email-line' : 'connect-email-line muted',
    ),
  );
  const actions = el('div', null, 'row-actions');
  const write = btn('Write my email', 'mail', 'button');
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
  write.addEventListener('click', () => writeEmail(slot, p, purpose, { onDone: paintSave }));
  actions.append(write, save);
  card.append(actions, slot);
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
  for (const p of people) list.append(personCard(p, plan.purpose));
  const nodes = [top, list];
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
  const box = el('section', null, 'connect-tracker card-surface');
  const paint = () => {
    const list = connections();
    box.replaceChildren(el('h3', 'Your connections'));
    if (!list.length) {
      box.append(el('p', 'People you save or email show up here, with a reminder to follow up.', 'fine'));
      return;
    }
    const ul = el('ul', null, 'connect-list');
    for (const c of list) {
      const li = el('li');
      const due = c.status === 'emailed' && !c.followedUpAt && daysSince(c.emailedAt) >= FOLLOW_UP_DAYS;
      const status =
        c.status === 'replied' ? `Replied ${shortDate(c.repliedAt)}` : c.status === 'emailed' ? (due ? 'Follow up now' : `Emailed ${shortDate(c.followedUpAt || c.emailedAt)}`) : 'Saved';
      const top = el('div', null, 'connect-row');
      top.append(el('strong', c.name), el('span', status, `connect-status ${c.status}${due ? ' due' : ''}`));
      li.append(top, el('span', c.institution, 'fine'));
      const row = el('div', null, 'row-actions');
      const slot = el('div', null, 'connect-mail');
      slot.hidden = true;
      if (c.status === 'saved') {
        const w = btn('Write email', 'mail', 'button small');
        w.addEventListener('click', () => writeEmail(slot, c, c.purpose || 'research', { onDone: paint }));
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
          f.addEventListener('click', () => writeEmail(slot, c, c.purpose || 'research', { kind: 'followup', onDone: paint }));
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

export function buildConnect() {
  const wrap = el('div', null, 'tool-body two-col connect');
  const left = el('div', null, 'connect-left');
  const form = el('div', null, 'tool-form card-surface');
  const label = el('label', null, 'field');
  const ask = el('textarea');
  Object.assign(ask, { rows: 3, maxLength: 600, placeholder: 'e.g. A cancer biology professor at Emory who takes undergraduates for the summer' });
  label.append(el('span', 'Who do you want to meet?', 'field-label'), ask);
  const chips = el('div', null, 'suggestions');
  for (const x of EXAMPLES) {
    const c = el('button', x, 'suggestion');
    c.type = 'button';
    c.addEventListener('click', () => {
      ask.value = x;
      ask.focus();
    });
    chips.append(c);
  }
  const go = btn('Find people', 'sparkle', 'button big');
  form.append(label, chips, go, el('p', 'Name a field, and a school or city if it matters. We use your profile and résumé to explain who fits you.', 'fine'));
  left.append(form, tracker());

  const right = el('div', null, 'tool-result');
  const last = load(LAST, null);
  if (last?.people?.length) renderResults(right, last);
  else {
    const e = el('div', null, 'empty-result');
    e.append(icon('people', 'icon big-icon'), el('h3', 'Real people, with the evidence'), el('p', 'Professors and researchers who recently published on what you care about, why each one fits you, and a first email in your voice.'));
    right.append(e);
  }

  let running = false;
  go.addEventListener('click', async () => {
    const text = ask.value.trim();
    if (text.length < 8) return toast('Tell us who you’re looking for, in a sentence.');
    if (running || !(await ensurePro('Find people to connect with'))) return;
    running = true;
    go.disabled = true;
    right.replaceChildren(loadingCard('Reading recent research records, ranking who fits you, and finding their pages… (about 30 seconds)'));
    try {
      const data = await proPost('/api/pro/connect', { ask: text, profile: profilePayload(), resume: getResume() });
      store(LAST, { plan: data.plan, people: data.people, tips: data.tips });
      renderResults(right, data);
    } catch (e) {
      right.replaceChildren(errorBox(e.message));
    } finally {
      running = false;
      go.disabled = false;
    }
  });
  wrap.append(left, right);
  return wrap;
}
