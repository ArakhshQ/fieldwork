// listing-sheet.js: one listing, opened from a result card, a board row, the shortlist or the city sheet.
// Desktop: the inspector, a right-hand panel that leaves the list usable beside it (click another card
// and it swaps). Phone: a bottom sheet with a grabber that drags down to close.
// It shows the title, host and place, the source trail (where each fact came from, unknowns said
// plainly), then View and apply, Save and Track, then "Want help with this one?" for students who
// can buy Pro (never in the phone app). Fires moment('listing'). Built with textContent only.

import { moment } from './moments.js';
import { el, externalLink, safeLink, reducedMotion } from './ui.js';
import { icon } from './icons.js';
import { inApp } from './platform.js';
import { isPro } from './pro.js';
import { noteTool } from './visit.js';
import { openOfferSheet } from './offer-sheet.js';
import { personPhoto, contactLinks } from './person-photo.js';
import { kindOf, KIND_LABEL, hostOf, titleOf, monogram, whereLine, sourceTrail, factChips, hostname } from './facts.js';

const WIDE = '(min-width: 1025px)';
let sheet = null;
let current = null;
let returnTo = null;

function build() {
  const d = document.createElement('dialog');
  d.id = 'listing-sheet';
  d.className = 'ds-sheet listing-sheet';
  d.setAttribute('aria-labelledby', 'ls-title');
  const grab = el('div', null, 'sheet-grab');
  grab.setAttribute('aria-hidden', 'true');
  const close = el('button', null, 'icon-button ls-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.append(icon('x'));
  close.addEventListener('click', () => closeListing());
  const body = el('div', null, 'ls-body');
  d.append(grab, close, body);
  document.body.append(d);
  // Escape closes the inspector too (a non-modal dialog doesn't do that by itself).
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeListing();
    }
  });
  d.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeListing();
  });
  // Modal (phone): a tap on the backdrop closes it.
  d.addEventListener('click', (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeListing();
  });
  d.addEventListener('close', () => {
    document.documentElement.classList.remove('inspecting');
    current = null;
    for (const c of document.querySelectorAll('.result-card.is-open')) c.classList.remove('is-open');
  });
  dragToClose(d, grab);
  // The inspector stays beside the list; Escape from anywhere on the page closes it, and so does leaving the view.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !d.open || d.contains(document.activeElement)) return;
    const picker = document.getElementById('picker');
    if (document.querySelector('dialog[open]:not(#listing-sheet)') || (picker && !picker.hidden)) return;
    closeListing();
  });
  window.addEventListener('hashchange', () => closeListing({ keepFocus: true }));
  return d;
}

/** Phone: pull the sheet down by its grabber (or its top edge) to close it. */
function dragToClose(d, grab) {
  let startY = null;
  let dy = 0;
  const down = (e) => {
    if (matchMedia(WIDE).matches) return;
    if (e.target !== grab && !(e.target === d && e.offsetY < 40)) return;
    startY = e.clientY;
    dy = 0;
    d.classList.add('dragging');
    grab.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (startY === null) return;
    dy = Math.max(0, e.clientY - startY);
    d.style.setProperty('--drag', `${dy}px`);
  };
  const up = () => {
    if (startY === null) return;
    startY = null;
    d.classList.remove('dragging');
    d.style.setProperty('--drag', '0px');
    if (dy > 110) closeListing();
  };
  grab.addEventListener('pointerdown', down);
  grab.addEventListener('pointermove', move);
  grab.addEventListener('pointerup', up);
  grab.addEventListener('pointercancel', up);
}

function chipRow(item) {
  const chips = factChips(item);
  if (!chips.length) return null;
  const row = el('div', null, 'ls-facts');
  for (const c of chips) row.append(el('span', c.text, `ds-badge${c.tone ? ` ${c.tone}` : ''}`));
  return row;
}

function trail(item) {
  const box = el('section', null, 'ls-trail');
  box.setAttribute('aria-labelledby', 'ls-trail-title');
  const h = el('h3', 'Where this comes from', 'ds-eyebrow');
  h.id = 'ls-trail-title';
  const list = el('ol', null, 'ls-trail-list');
  for (const t of sourceTrail(item)) {
    const li = el('li', null, `ls-trail-item${t.unknown ? ' unknown' : ''}${t.soon ? ' soon' : ''}`);
    li.append(el('span', t.label, 'ls-trail-label'));
    const v = el('span', null, 'ls-trail-text');
    if (t.href) {
      const a = externalLink(t.text, t.href);
      a.append(icon('arrow', 'icon out'));
      v.append(a);
    } else v.textContent = t.text;
    li.append(v);
    list.append(li);
  }
  box.append(h, list);
  return box;
}

function actions(item, from) {
  const box = el('div', null, 'ls-actions');
  const kind = kindOf(item);
  const url = safeLink(item.url || item.link);
  const award = url && /(^|\.)(nsf|nih)\.gov$/.test(hostname(url));
  if (url) {
    const label = kind === 'lab' ? 'Open the grant record' : award ? 'Open the award record' : kind === 'program' ? 'Open the official page' : 'View and apply';
    const go = externalLink(label, url, `button block ${kind === 'lab' || award ? 'ghost' : ''}`);
    go.append(icon('arrow', 'icon out'));
    go.addEventListener('click', () => noteTool(kind === 'program' ? 'Opened a program’s official page' : 'Opened a posting'));
    box.append(go);
  }
  // Save and Track come from cards.js lazily, so this sheet stays light for Home's board.
  const row = el('div', null, 'ls-row-actions');
  box.append(row);
  import('./cards.js').then(({ saveButton, trackButton }) => {
    if (!row.isConnected && current !== item) return;
    const save = saveButton(item, { from: 'listing', label: true });
    save.classList.add('button', 'ghost');
    row.append(save, trackButton(item, 'button ghost'));
  });
  return box;
}

function person(item) {
  const kind = kindOf(item);
  if (!item.pi || (kind !== 'lab' && kind !== 'program')) return null;
  const p = { name: item.pi, org: item.institution || item.host || '' };
  const box = el('section', null, 'ls-person');
  const row = el('div', null, 'ls-person-row');
  const text = el('div', null, 'ls-person-text');
  text.append(el('span', kind === 'lab' ? 'Professor' : 'Program director', 'ds-eyebrow'), el('strong', p.name), el('span', p.org, 'fine'));
  row.append(personPhoto(p, { size: 'sm', watch: row }), text);
  const how = el('details', null, 'ls-reach');
  how.append(el('summary', 'How to reach them'));
  how.addEventListener('toggle', () => {
    if (!how.open || how.dataset.looked) return;
    how.dataset.looked = '1';
    how.append(contactLinks(p, { known: { email: item.email || '' } }));
  });
  box.append(row, how);
  return box;
}

function about(item) {
  const kind = kindOf(item);
  const rows = [];
  let text = String(item.snippet || '');
  if (kind === 'lab' && item.projectTitle) text = text.replace(/^New grant: “[^”]*”\.\s*/, '');
  text = text.replace(/\s*Run by [^.]+\./, '').replace(/^[^.]*?,\s[A-Z]{2}\.\s*/, '').replace(/^Under \d+ miles? from the place you picked\.\s*/, '').trim();
  if (text && kind !== 'internship') rows.push(['About', text]);
  if (item.eligibilityEvidence) rows.push(['Who can apply', item.eligibilityEvidence]);
  if (kind === 'lab' && item.fundingEvidence) rows.push(['Pay', item.fundingEvidence]);
  if (!rows.length) return null;
  const dl = el('dl', null, 'ls-about');
  for (const [k, v] of rows) dl.append(el('dt', k), el('dd', v));
  return dl;
}

function proBlock(item) {
  if (inApp() || isPro()) return null;
  const box = el('section', null, 'ls-pro');
  box.setAttribute('aria-labelledby', 'ls-pro-title');
  const seal = el('span', null, 'ds-seal');
  seal.setAttribute('aria-hidden', 'true');
  const h = el('h3', 'Want help with this one?');
  h.id = 'ls-pro-title';
  const p = el('p', 'Pro reads it and checks you qualify, fills out the form, tailors your résumé to it and drafts the email. You check everything before it’s sent.');
  const week = el('button', 'Get 7 days: $6.99', 'button pro-action');
  week.type = 'button';
  week.addEventListener('click', () => {
    closeListing({ keepFocus: true });
    openOfferSheet({ from: 'listing', prefer: 'week', item });
  });
  const trial = el('button', 'Try Pro free for 3 days', 'link-button');
  trial.type = 'button';
  trial.addEventListener('click', () => {
    closeListing({ keepFocus: true });
    openOfferSheet({ from: 'listing', prefer: 'trial', item });
  });
  const row = el('div', null, 'ls-pro-actions');
  row.append(week, trial);
  const head = el('div', null, 'ls-pro-head');
  head.append(seal, h);
  box.append(head, p, row);
  return box;
}

function fill(item, from) {
  const body = sheet.querySelector('.ls-body');
  const kind = kindOf(item);
  sheet.dataset.kind = kind;
  const head = el('header', null, 'ls-head');
  const mono = el('span', monogram(hostOf(item)), 'ds-mono ls-mono');
  mono.setAttribute('aria-hidden', 'true');
  const kicker = el('p', null, 'ls-kicker');
  kicker.append(el('span', KIND_LABEL[kind], `card-kind k-${kind}`));
  const title = el('h2', titleOf(item), 'ls-title');
  title.id = 'ls-title';
  title.tabIndex = -1;
  const where = whereLine(item);
  head.append(mono, kicker, title);
  if (where) head.append(el('p', where, 'ls-where'));
  const parts = [head, chipRow(item), actions(item, from), trail(item), person(item), about(item), proBlock(item)];
  const foot = el('p', kind === 'internship' ? 'Internium links to the employer’s own posting. Check pay, dates and requirements there before you apply.' : 'Dates and pay can change between years. Confirm them on the program’s own page before you plan.', 'ls-foot fine');
  parts.push(foot);
  body.replaceChildren(...parts.filter(Boolean));
  body.scrollTop = 0;
  sheet.scrollTop = 0;
}

/** Open one listing. item: a search result, or a board row { id, title, company, city, state, url }. */
export function openListing(item, { from = 'discover', returnFocus = null } = {}) {
  if (typeof window === 'undefined' || !item) return Promise.resolve(false);
  if (!sheet) sheet = build();
  const wide = matchMedia(WIDE).matches;
  const swapping = sheet.open && current && current.id !== item.id;
  if (!sheet.open) returnTo = returnFocus || document.activeElement;
  else if (returnFocus) returnTo = returnFocus;
  current = item;
  fill(item, from);
  for (const c of document.querySelectorAll('.result-card.is-open')) c.classList.remove('is-open');
  returnFocus?.closest?.('.result-card')?.classList.add('is-open');
  if (!sheet.open) {
    if (wide) {
      sheet.show();
      document.documentElement.classList.add('inspecting');
    } else sheet.showModal();
  } else if (swapping && !reducedMotion()) {
    sheet.classList.remove('swap');
    void sheet.offsetWidth;
    sheet.classList.add('swap');
  }
  sheet.querySelector('.ls-title')?.focus({ preventScroll: true });
  moment('listing', { from });
  return Promise.resolve(true);
}

/** Close the sheet and give focus back to whatever opened it. */
export function closeListing({ keepFocus = false } = {}) {
  if (!sheet?.open) return;
  sheet.close();
  const back = returnTo;
  returnTo = null;
  if (!keepFocus && back?.isConnected) back.focus({ preventScroll: true });
}
