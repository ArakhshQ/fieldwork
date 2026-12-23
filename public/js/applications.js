// Applications board: drag cards between stages (or use the stage menu).
import { $, el, externalLink, toast, daysUntil, openDialog, closeDialog, safeLink, shortDate, celebrate, downloadCalendar, applicationEvent } from './ui.js';
import { getState, STAGES, updateApplication, removeApplication, track, exportData, getOutreach, markReplied } from './store.js';
import { draftFollowUp, hasOutreach } from './pro.js';
import { nextStepLabel, workspaceHref, getAssist, seedAssist, stepsDone } from './workspace.js';
import { isPro } from './pro.js';
import { gmailRepliesAvailable, checkReplies } from './gmail.js';
import { icon } from './icons.js';

let dragId = null;

function deadlineChip(a) {
  const d = daysUntil(a.deadline);
  if (d === null || ['Offer', 'Closed'].includes(a.status)) return null;
  const text = d < 0 ? 'Deadline passed' : d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : `${d} days left`;
  return el('span', text, `due ${d < 0 ? 'past' : d <= 7 ? 'soon' : 'later'}`);
}

function checklist(a) {
  const p = getState().profile;
  const body = openDialog(`Get ready: ${a.title}`, [
    'A general checklist to work through. It is not a list of this program’s exact requirements.',
  ]);
  const items = [
    !p.major && 'Add your field to your profile so searches and drafts fit you.',
    'Open the listing and confirm the current deadline and who can apply.',
    'Update your résumé or academic CV for this role.',
    'Write a short statement on why this lab or team, and what you want to learn.',
    'Check whether they ask for a transcript, references or a writing sample.',
    'Ask recommenders at least three weeks before the deadline.',
    'Read the whole application once more before you submit it.',
  ].filter(Boolean);
  const list = el('ul', null, 'checklist');
  for (const text of items) {
    const li = el('li');
    const label = el('label', null, 'check');
    const box = el('input');
    box.type = 'checkbox';
    label.append(box, el('span', text));
    li.append(label);
    list.append(li);
  }
  body.append(list);
  if (a.status === 'Saved') {
    const b = el('button', 'Move to Preparing', 'button');
    b.addEventListener('click', () => {
      updateApplication(a.id, { status: 'Preparing' });
      closeDialog();
      toast('Moved to Preparing.');
    });
    body.append(b);
  }
}

function card(a) {
  const node = el('article', null, `app-card${a.status === 'Offer' ? ' earned' : ''}`);
  node.draggable = true;
  node.dataset.id = a.id;
  node.addEventListener('dragstart', (e) => {
    dragId = a.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', a.id);
    requestAnimationFrame(() => node.classList.add('dragging'));
  });
  node.addEventListener('dragend', () => {
    dragId = null;
    node.classList.remove('dragging');
  });

  // A thin arc: how many of the five steps are done.
  let done = 0;
  try {
    done = stepsDone(a).filter(Boolean).length;
  } catch {
    done = 0;
  }
  const arc = el('span', `${done}/5`, `app-arc${done === 5 ? ' done' : ''}`);
  arc.style.setProperty('--p', String(done * 20));
  arc.setAttribute('aria-label', `${done} of 5 steps done`);
  arc.title = `${done} of 5 steps done`;
  const top = el('div', null, 'app-top');
  const h = el('h4', a.title);
  const org = getAssist(a.id)?.read?.organization || hostOf(a.url);
  if (org) h.append(el('span', org, 'app-sub'));
  top.append(arc, h);
  node.append(top);
  const chip = deadlineChip(a);
  if (chip) node.append(chip);
  const next = nextStepLabel(a);
  const open = el('a', null, `app-open ${next ? '' : 'quiet'}`);
  open.href = workspaceHref(a.id);
  open.draggable = false;
  open.append(el('span', next || 'Open'), icon('arrow', 'icon go-arrow'));
  node.append(open);
  if (safeLink(a.url)) node.append(externalLink('Open listing', a.url, 'app-link'));

  const more = el('details', null, 'app-more');
  more.append(el('summary', 'Details'));
  const stageLabel = el('label', 'Stage');
  const stage = el('select');
  for (const s of STAGES) stage.append(el('option', s));
  stage.value = a.status;
  stage.addEventListener('change', () => updateApplication(a.id, { status: stage.value }));
  stageLabel.append(stage);
  const dueLabel = el('label', 'Your deadline');
  const due = el('input');
  due.type = 'date';
  due.value = a.deadline || '';
  due.addEventListener('change', () => updateApplication(a.id, { deadline: due.value }));
  dueLabel.append(due);
  const notesLabel = el('label', 'Notes');
  const notes = el('textarea');
  notes.maxLength = 1000;
  notes.rows = 3;
  notes.placeholder = 'Next step, contact, requirements…';
  notes.value = a.notes || '';
  notes.addEventListener('change', () => updateApplication(a.id, { notes: notes.value }));
  notesLabel.append(notes);
  const actions = el('div', null, 'app-actions');
  const prep = el('button', 'Checklist', 'button small ghost');
  prep.type = 'button';
  prep.addEventListener('click', () => checklist(a));
  const remove = el('button', 'Remove', 'link-button danger');
  remove.type = 'button';
  remove.addEventListener('click', () => {
    if (confirm(`Remove “${a.title}” from Applications?`)) removeApplication(a.id);
  });
  actions.append(prep, remove);
  if (a.deadline) {
    const cal = el('button', 'Add to calendar', 'button small ghost');
    cal.type = 'button';
    cal.addEventListener('click', () => {
      downloadCalendar([applicationEvent(a, a.status === 'Applied' && hasOutreach(a.id))], 'internium-date.ics');
      toast('Calendar file downloaded. Open it to add the date.');
    });
    actions.prepend(cal);
  }
  const sent = getOutreach(a.id);
  if (sent) {
    const replied = !!sent.repliedAt;
    const reply = el('button', replied ? `Replied ${shortDate(sent.repliedAt)} · undo` : 'They replied', `button small ${replied ? 'ghost' : ''}`);
    reply.type = 'button';
    reply.addEventListener('click', () => {
      markReplied(a.id, !replied);
      if (replied) {
        updateApplication(a.id, { notes: (a.notes || '').replace(/\s*Replied [^.]*\.$/, '') });
        return;
      }
      updateApplication(a.id, { notes: `${a.notes ? a.notes + ' ' : ''}Replied ${shortDate(new Date())}.`.slice(0, 1000) });
      celebrate();
      toast('A reply! Answer within a day or two. If they offer a call, practice with Interview practice first.');
    });
    more.append(reply);
  }
  if (sent && !sent.repliedAt && ['Applied', 'Preparing'].includes(a.status)) {
    const follow = el('button', 'Draft a follow-up', 'button small pro-action');
    follow.type = 'button';
    follow.addEventListener('click', () => draftFollowUp(a));
    more.append(follow);
  }
  more.append(stageLabel, dueLabel, notesLabel, actions);
  node.append(more);
  return node;
}

// Phones show one stage at a time; this is the one picked (or the first with anything in it).
let phoneStage = null;

function paintStages(apps) {
  const box = $('apps-stages');
  if (!box) return;
  const counts = Object.fromEntries(STAGES.map((s) => [s, apps.filter((a) => a.status === s).length]));
  if (!phoneStage || (!counts[phoneStage] && apps.length)) phoneStage = STAGES.find((s) => counts[s]) || STAGES[0];
  box.hidden = !apps.length;
  box.replaceChildren(
    ...STAGES.map((s) => {
      const b = el('button', null);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(s === phoneStage));
      b.tabIndex = s === phoneStage ? 0 : -1;
      b.append(document.createTextNode(`${s} `), el('span', String(counts[s]), 'seg-n'));
      b.addEventListener('click', () => {
        phoneStage = s;
        renderBoard();
        box.querySelector('[aria-selected="true"]')?.focus();
      });
      return b;
    }),
  );
  // Arrow keys move between stages, as tabs do.
  box.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const i = STAGES.indexOf(phoneStage) + (e.key === 'ArrowRight' ? 1 : -1);
    phoneStage = STAGES[(i + STAGES.length) % STAGES.length];
    renderBoard();
    box.querySelector('[aria-selected="true"]')?.focus();
  };
}

export function renderBoard() {
  const board = $('board');
  const open = new Set([...board.querySelectorAll('details[open]')].map((d) => d.closest('.app-card')?.dataset.id));
  board.replaceChildren();
  const apps = getState().applications;
  paintStages(apps);
  for (const stage of STAGES) {
    const col = el('section', null, `column${stage === phoneStage ? ' current' : ''}`);
    col.dataset.stage = stage;
    col.setAttribute('aria-label', stage);
    const items = apps.filter((a) => a.status === stage);
    const head = el('h3');
    head.append(el('span', stage, 'stage-name'), el('span', String(items.length), 'count'));
    col.append(head);
    const list = el('div', null, 'column-list');
    for (const a of items) {
      const c = card(a);
      if (open.has(a.id)) c.querySelector('details').open = true;
      list.append(c);
    }
    if (!items.length) list.append(el('p', stage === 'Saved' ? 'Track a result to start.' : 'Drop a card here.', 'column-empty'));
    col.append(list);
    col.addEventListener('dragover', (e) => {
      if (!dragId) return;
      e.preventDefault();
      col.classList.add('over');
    });
    col.addEventListener('dragleave', (e) => {
      if (!col.contains(e.relatedTarget)) col.classList.remove('over');
    });
    col.addEventListener('drop', (e) => {
      e.preventDefault();
      col.classList.remove('over');
      const id = dragId || e.dataTransfer.getData('text/plain');
      const app = getState().applications.find((x) => x.id === id);
      if (app && app.status !== stage) {
        updateApplication(id, { status: stage });
        toast(`Moved to ${stage}.`);
      }
    });
    board.append(col);
  }
  // Nothing tracked yet: say what to do next instead of six empty columns.
  let empty = $('apps-empty');
  if (!apps.length) {
    if (!empty) {
      empty = el('div', null, 'empty apps-empty');
      empty.id = 'apps-empty';
      const glyph = el('span', null, 'ds-empty-glyph');
      glyph.setAttribute('aria-hidden', 'true');
      const find = el('a', 'Find what’s open', 'button');
      find.href = '#discover';
      const saved = el('a', 'Add from your shortlist', 'button ghost');
      saved.href = '#saved';
      const row = el('div', null, 'empty-actions');
      row.append(find, saved);
      empty.append(glyph, el('h3', 'Nothing tracked yet.'), el('p', 'Add a listing here and Internium walks you through it: read it, ready your résumé, write, send and follow up.'), row);
      board.before(empty);
    }
    board.hidden = true;
  } else {
    empty?.remove();
    board.hidden = false;
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Add an application: pick from what you saved (one tap each), or add something you found
 * elsewhere (a title is enough; with Pro, Apply with AI looks the listing up by itself).
 */
function addApplicationDialog() {
  const body = openDialog('Add an application', []);
  const tabs = el('div', null, 'segmented add-tabs');
  tabs.setAttribute('role', 'tablist');
  const panel = el('div', null, 'add-panel');
  const show = (which) => {
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === which));
    panel.replaceChildren(which === 'saved' ? savedPanel() : otherPanel());
    panel.querySelector('input')?.focus();
  };
  const fresh = () => {
    const tracked = new Set(getState().applications.map((a) => a.id));
    return getState().saved.filter((s) => !tracked.has(s.id));
  };
  for (const [key, label] of [
    ['saved', `From your saved list (${fresh().length})`],
    ['other', 'Something else'],
  ]) {
    const b = el('button', label, 'seg');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.dataset.tab = key;
    b.addEventListener('click', () => show(key));
    tabs.append(b);
  }

  function savedPanel() {
    const box = el('div', null, 'add-saved');
    const items = fresh();
    if (!items.length) {
      box.append(el('p', getState().saved.length ? 'Everything you saved is already in Applications.' : 'You haven’t saved anything yet. Save opportunities from Discover or Local Scout, and they show up here.', 'fine'));
      const other = el('button', 'Add something you found elsewhere', 'button small ghost');
      other.type = 'button';
      other.addEventListener('click', () => show('other'));
      box.append(other);
      return box;
    }
    const filter = Object.assign(el('input'), { type: 'search', placeholder: 'Filter your saved list', autocomplete: 'off' });
    filter.setAttribute('aria-label', 'Filter your saved list');
    if (items.length > 6) box.append(filter);
    const list = el('ul', null, 'add-list');
    const rows = items.map((s) => {
      const li = el('li', null, 'add-row');
      const text = el('div', null, 'add-row-text');
      text.append(el('strong', s.title), el('small', [s.organization || s.org || '', hostOf(s.url)].filter(Boolean).join(' · ')));
      const add = el('button', null, 'button small');
      add.type = 'button';
      add.append(icon('plus'), el('span', 'Add'));
      add.addEventListener('click', () => {
        const r = track({ id: s.id, title: s.title, url: s.url });
        if (r === 'full') return toast('Applications is full. Remove an old one first.');
        const open = el('a', 'Open', 'button small ghost');
        open.href = workspaceHref(s.id);
        open.addEventListener('click', () => closeDialog());
        add.replaceWith(el('span', 'Added', 'added-tag'), open);
        li.classList.add('added');
      });
      li.append(text, add);
      li.dataset.q = `${s.title} ${s.organization || ''} ${s.url}`.toLowerCase();
      return li;
    });
    list.append(...rows);
    filter.addEventListener('input', () => {
      const q = filter.value.trim().toLowerCase();
      for (const li of rows) li.hidden = !!q && !li.dataset.q.includes(q);
    });
    box.append(list);
    return box;
  }

  function otherPanel() {
    const form = el('form', null, 'stack');
    const titleLabel = el('label', 'What is it?');
    const title = el('input');
    title.required = true;
    title.maxLength = 200;
    title.placeholder = 'e.g. Summer research, Smith Lab at Duke';
    titleLabel.append(title);
    const urlLabel = el('label', 'Link to the listing (optional)');
    const url = el('input');
    url.type = 'url';
    url.placeholder = 'https://';
    urlLabel.append(url);
    const note = el('p', isPro() ? 'No link? Apply with AI looks the listing up from its name.' : 'Add the link if you have it, so Internium can read the listing.', 'fine');
    const submit = el('button', 'Add and open it', 'button');
    form.append(titleLabel, urlLabel, note, submit);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (url.value && !safeLink(url.value)) {
        url.setCustomValidity('Use a link that starts with http:// or https://');
        url.reportValidity();
        return;
      }
      const id = crypto.randomUUID();
      const result = track({ id, title: title.value.trim(), url: url.value });
      closeDialog();
      if (result === 'full') return toast('Applications is full. Remove an old one first.');
      location.hash = workspaceHref(id);
    });
    url.addEventListener('input', () => url.setCustomValidity(''));
    return form;
  }

  body.append(tabs, panel);
  show(fresh().length ? 'saved' : 'other');
}

/** Applications sent from Gmail through Internium that haven't had a reply yet. */
function waitingOnReply() {
  return getState()
    .applications.filter((a) => ['Applied', 'Preparing'].includes(a.status))
    .map((a) => ({ a, s: getAssist(a.id) }))
    .filter(({ s }) => s.threadId && !s.repliedAt)
    .map(({ a, s }) => ({ id: a.id, threadId: s.threadId, sentAt: s.submittedAt }));
}

async function checkGmailReplies(button) {
  const items = waitingOnReply();
  if (!items.length) return toast('Nothing to check yet. Replies are checked for emails sent from Internium.');
  button.disabled = true;
  try {
    const found = await checkReplies(items);
    for (const r of found) {
      seedAssist(r.id, { repliedAt: r.repliedAt });
      const a = getState().applications.find((x) => x.id === r.id);
      if (a) updateApplication(a.id, { notes: `${a.notes ? a.notes + ' ' : ''}Replied ${shortDate(r.repliedAt)}.`.slice(0, 1000) });
    }
    if (found.length) {
      celebrate();
      toast(`${found.length} repl${found.length === 1 ? 'y' : 'ies'}! Open ${found.length === 1 ? 'it' : 'them'} in Gmail and answer within a day or two.`);
    } else toast(`No replies yet on ${items.length} application${items.length === 1 ? '' : 's'}. Follow-ups are on your Home page when it’s time.`);
  } catch (e) {
    toast(e.message);
  } finally {
    button.disabled = false;
  }
}

export function initApplications() {
  $('add-application').addEventListener('click', addApplicationDialog);
  const replies = $('check-replies');
  replies.addEventListener('click', () => checkGmailReplies(replies));
  const paintReplies = () => (replies.hidden = !gmailRepliesAvailable() || !waitingOnReply().length);
  window.addEventListener('fieldwork:config', paintReplies);
  window.addEventListener('hashchange', paintReplies);
  paintReplies();
  $('export-data').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(exportData(), null, 2)], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const a = el('a');
    a.href = href;
    a.download = 'internium-export.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  });
}
