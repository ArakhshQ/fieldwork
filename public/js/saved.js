// Saved: the shortlist. Rows with their deadlines counting down (ember at 14 days or less), a tick to
// compare two or three side by side on paper, and the way to each listing, to tracking it, or to remove it.
import { $, el, externalLink, openDialog, safeLink, toast } from './ui.js';
import { getState, toggleSave, isSaved, track } from './store.js';
import { trackButton } from './cards.js';
import { icon } from './icons.js';
import { moment } from './moments.js';
import { openListing } from './listing-sheet.js';
import { workspaceHref } from './workspace.js';
import { kindOf, KIND_LABEL, hostOf, titleOf, monogram, placeOf, payOf, deadlineOf, receiptOf } from './facts.js';

const chosen = new Set();
const nudged = new Set(); // deadline moments already sent this page view
let filter = 'all';
let order = 'deadline';

function paintTray() {
  const n = chosen.size;
  $('compare-tray').hidden = n === 0;
  $('compare-count').textContent = `${n} of 3 selected`;
  $('compare-go').disabled = n < 2;
}

function seg(box, items, current, onPick) {
  box.replaceChildren(
    ...items.map(([value, label, n]) => {
      const b = el('button', null);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(value === current));
      b.append(document.createTextNode(label));
      if (typeof n === 'number') b.append(document.createTextNode(' '), el('span', n.toLocaleString(), 'seg-n'));
      b.addEventListener('click', () => onPick(value));
      return b;
    }),
  );
}

function stat(n, label, cls = '') {
  const p = el('p', null, `saved-stat ${cls}`);
  p.append(el('strong', typeof n === 'number' ? n.toLocaleString() : n), el('span', label));
  return p;
}

function whenBox(r) {
  const d = deadlineOf(r);
  const box = el('div', null, 'saved-when');
  if (!d) {
    box.classList.add('none');
    box.append(el('span', kindOf(r) === 'internship' ? 'No deadline stated' : 'No deadline on its page yet'));
    return box;
  }
  if (d.passed) {
    box.classList.add('passed');
    box.append(el('strong', 'Closed'), el('span', d.md));
    return box;
  }
  if (d.soon) box.classList.add('soon');
  box.append(el('strong', d.days === 0 ? 'Today' : d.days === 1 ? '1 day' : `${d.days} days`), el('span', `Apply by ${d.md}`));
  return box;
}

function row(r) {
  const li = el('li', null, `saved-row k-${kindOf(r)}${chosen.has(r.id) ? ' picked' : ''}`);
  li.dataset.id = r.id;
  const pick = el('label', null, 'saved-pick');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = chosen.has(r.id);
  box.setAttribute('aria-label', `Compare: ${titleOf(r)}`);
  box.addEventListener('change', () => {
    if (box.checked && chosen.size >= 3) {
      box.checked = false;
      toast('Compare up to three at a time.');
      return;
    }
    box.checked ? chosen.add(r.id) : chosen.delete(r.id);
    li.classList.toggle('picked', box.checked);
    paintTray();
  });
  pick.append(box);

  const mono = el('span', monogram(hostOf(r)), 'ds-mono');
  mono.setAttribute('aria-hidden', 'true');
  const main = el('div', null, 'saved-main');
  const title = el('button', titleOf(r), 'saved-title');
  title.type = 'button';
  title.addEventListener('click', () => openListing(r, { from: 'saved', returnFocus: title }));
  const meta = el('p', null, 'saved-meta');
  meta.append(el('span', KIND_LABEL[kindOf(r)], `card-kind k-${kindOf(r)}`));
  const place = placeOf(r);
  const host = hostOf(r);
  if (host || place) meta.append(el('span', [host, place?.text].filter(Boolean).join(' · ')));
  const pay = payOf(r);
  if (pay) meta.append(el('span', pay));
  main.append(title, meta);

  const acts = el('div', null, 'saved-acts');
  const url = safeLink(r.url);
  if (url) {
    const open = externalLink('', url, 'icon-button');
    open.append(icon('arrow', 'icon out'));
    open.setAttribute('aria-label', `Open the listing: ${titleOf(r)}`);
    open.title = 'Open the listing';
    acts.append(open);
  }
  const tracked = getState().applications.some((a) => a.id === r.id);
  const tr = el('a', null, `icon-button${tracked ? ' tracked' : ''}`);
  tr.href = tracked ? workspaceHref(r.id) : '#';
  tr.append(icon(tracked ? 'check' : 'board'));
  tr.setAttribute('aria-label', tracked ? `In Applications. Open it: ${titleOf(r)}` : `Add to Applications: ${titleOf(r)}`);
  tr.title = tracked ? 'In Applications' : 'Add to Applications';
  if (!tracked)
    tr.addEventListener('click', (e) => {
      e.preventDefault();
      const res = track(r);
      if (res === 'full') return toast('Applications is full. Remove an old one first.');
      toast('Added to Applications.', { label: 'Start applying', href: workspaceHref(r.id) });
    });
  const remove = el('button', null, 'icon-button save-button');
  remove.type = 'button';
  remove.setAttribute('aria-pressed', 'true');
  remove.append(icon('bookmark'));
  remove.setAttribute('aria-label', `Remove from your shortlist: ${titleOf(r)}`);
  remove.title = 'Remove';
  remove.addEventListener('click', () => {
    toggleSave(r);
    toast('Removed from your shortlist.', { label: 'Undo', onClick: () => !isSaved(r.id) && toggleSave(r) });
  });
  acts.append(tr, remove);
  li.append(pick, mono, main, whenBox(r), acts);
  return li;
}

export function renderSaved() {
  const { saved } = getState();
  for (const id of [...chosen]) if (!saved.some((s) => s.id === id)) chosen.delete(id);
  $('saved-empty').hidden = saved.length > 0;
  $('saved-sub').hidden = saved.length === 0;
  $('saved-tools').hidden = saved.length < 2;

  // The numbers that matter: how many, how many close within two weeks, and the next date.
  const dated = saved.map((r) => ({ r, d: deadlineOf(r) })).filter((x) => x.d && !x.d.passed);
  const soon = dated.filter((x) => x.d.soon);
  const next = dated.sort((a, b) => a.d.days - b.d.days)[0];
  const stats = $('saved-stats');
  stats.hidden = saved.length === 0;
  stats.replaceChildren(stat(saved.length, 'saved'));
  if (soon.length) stats.append(stat(soon.length, 'close within 14 days', 'soon'));
  if (next) stats.append(stat(next.d.md, 'next deadline', next.d.soon ? 'soon' : ''));
  // A deadline two weeks away or less is a moment (craft may offer the week pass, once per program).
  for (const { r, d } of soon)
    if (!nudged.has(r.id)) {
      nudged.add(r.id);
      moment('deadline', { from: 'saved', id: r.id, title: titleOf(r), days: d.days, date: d.date });
    }

  const counts = { all: saved.length, internship: 0, program: 0, lab: 0, web: 0 };
  for (const r of saved) counts[kindOf(r)]++;
  if (filter !== 'all' && !counts[filter]) filter = 'all';
  seg(
    $('saved-filter'),
    [['all', 'All', counts.all], ['internship', 'Internships', counts.internship], ['program', 'Programs', counts.program], ['lab', 'Labs', counts.lab], ['web', 'Web', counts.web]].filter(([k, , n]) => k === 'all' || n),
    filter,
    (v) => {
      filter = v;
      renderSaved();
    },
  );
  seg($('saved-order'), [['deadline', 'By deadline'], ['newest', 'Newest']], order, (v) => {
    order = v;
    renderSaved();
  });

  let list = saved.filter((r) => filter === 'all' || kindOf(r) === filter);
  if (order === 'deadline') {
    const key = (r) => {
      const d = deadlineOf(r);
      return d ? (d.passed ? 1e6 + d.days * -1 : d.days) : 5e5;
    };
    list = [...list].sort((a, b) => key(a) - key(b));
  }
  $('saved-cards').replaceChildren(...list.map(row));
  paintTray();
}

function compare() {
  const picks = getState().saved.filter((r) => chosen.has(r.id));
  const body = openDialog('Side by side', []);
  body.closest('dialog').classList.add('wide');
  const sheet = el('div', null, 'ds-paper compare-sheet');
  const table = el('table', null, 'compare-table');
  const thead = el('thead');
  const hr = el('tr');
  hr.append(el('th', ''));
  for (const r of picks) {
    const th = el('th');
    th.scope = 'col';
    th.append(externalLink(titleOf(r), r.url), el('span', hostOf(r), 'fine'));
    hr.append(th);
  }
  thead.append(hr);
  const rows = [
    ['Kind', (r) => KIND_LABEL[kindOf(r)]],
    ['Deadline', (r) => {
      const d = deadlineOf(r);
      return d ? (d.passed ? `Closed ${d.md}` : `${d.md}, ${d.year} · ${d.days === 0 ? 'today' : `${d.days} days`}`) : '';
    }],
    ['Pay', (r) => payOf(r)],
    ['Place', (r) => placeOf(r)?.text || ''],
    ['Who can apply', (r) => r.eligibilityEvidence || ''],
    ['Source', (r) => receiptOf(r).text],
  ];
  const tbody = el('tbody');
  for (const [label, get] of rows) {
    const tr = el('tr');
    const th = el('th', label);
    th.scope = 'row';
    tr.append(th);
    const values = picks.map(get);
    const known = values.filter(Boolean);
    // Where the picks differ, the paper marker shows it.
    const differ = known.length > 1 && new Set(known.map((v) => v.toLowerCase())).size > 1;
    picks.forEach((r, i) => {
      const v = values[i];
      const td = el('td', null, v ? (differ ? 'diff' : '') : 'missing');
      if (label === 'Deadline' && deadlineOf(r)?.soon) td.classList.add('soon');
      if (v && differ && label !== 'Source') td.append(el('mark', v));
      else td.textContent = v || 'Not stated';
      tr.append(td);
    });
    tbody.append(tr);
  }
  const tfoot = el('tfoot');
  const fr = el('tr');
  fr.append(el('td', ''));
  for (const r of picks) {
    const td = el('td');
    td.append(trackButton(r, 'button small'));
    fr.append(td);
  }
  tfoot.append(fr);
  table.append(thead, tbody, tfoot);
  sheet.append(table, el('p', 'Read from each listing and its source. Marked where they differ. Anything not stated wasn’t on the page, so check the listing.', 'compare-note'));
  body.append(sheet);
}

export function initSaved() {
  $('compare-go').addEventListener('click', compare);
  $('compare-clear').addEventListener('click', () => {
    chosen.clear();
    renderSaved();
  });
  $('dialog').addEventListener('close', () => $('dialog').classList.remove('wide'));
}
