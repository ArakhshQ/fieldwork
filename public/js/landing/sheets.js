// landing/sheets.js: the city sheet (a lit city on the atlas, or "Browse by city") and the dark-area
// sheet (a tap where nothing is lit). Native <dialog class="ds-sheet">: a bottom sheet on phones,
// a right panel on desktop (ds.css). Escape closes, focus returns to what opened it.
import { toggleSave, isSaved, getState } from '../store.js';
import { searchFor } from '../discover.js';
import { openScoutFor } from '../studio.js';
import { US_STATES, toast } from '../ui.js';
import { moment } from '../moments.js';
import { openListing } from '../listing-sheet.js';
import { h, glyph, num, getJSON, reduced } from './fx.js';
import { fromInternship, fromProgram, itemOf } from './board.js';

let dialog = null;
let returnTo = null;

function sheet() {
  if (dialog) return dialog;
  dialog = h('dialog', 'ds-sheet lp-sheet');
  dialog.setAttribute('aria-labelledby', 'lp-sheet-title');
  dialog.addEventListener('close', () => {
    const back = returnTo;
    returnTo = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
  });
  // A tap on the dimmed page closes it.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  // Drag the grabber area down to close (phones).
  let startY = null;
  dialog.addEventListener('touchstart', (e) => {
    startY = dialog.scrollTop <= 0 ? e.touches[0].clientY : null;
  }, { passive: true });
  dialog.addEventListener('touchmove', (e) => {
    if (startY === null) return;
    const dy = Math.max(0, e.touches[0].clientY - startY);
    if (!reduced()) dialog.style.setProperty('--drag', `${dy}px`);
  }, { passive: true });
  dialog.addEventListener('touchend', (e) => {
    if (startY === null) return;
    const dy = (e.changedTouches[0]?.clientY || startY) - startY;
    dialog.style.setProperty('--drag', '0px');
    startY = null;
    if (dy > 90) dialog.close();
  });
  (document.getElementById('view-home') || document.body).append(dialog);
  return dialog;
}

function open(nodes, from) {
  const d = sheet();
  returnTo = from || document.activeElement;
  const close = h('button', 'icon-button lp-sheet-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.append(glyph('x'));
  close.addEventListener('click', () => d.close());
  d.replaceChildren(close, ...nodes);
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  return d;
}

const stateName = (abbr) => US_STATES.find(([a]) => a === abbr)?.[1] || abbr || '';

function saveButton(row) {
  const b = h('button', 'icon-button lp-save');
  b.type = 'button';
  const paint = () => {
    const on = isSaved(row.id);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? `Saved: ${row.title}` : `Save ${row.title}`);
  };
  b.append(glyph('bookmark'));
  paint();
  b.addEventListener('click', () => {
    const on = toggleSave(itemOf(row));
    paint();
    if (on) {
      moment('save', { from: 'city' });
      toast('Saved to your shortlist.');
    }
  });
  return b;
}

function itemRow(row) {
  const li = h('li', 'lp-sheet-item');
  const a = h('a', 'lp-sheet-link');
  a.href = row.url || '#discover';
  if (row.url) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  const dot = h('span', `ds-live${row.kind === 'program' ? ' lp-prog' : ''}`);
  dot.setAttribute('aria-hidden', 'true');
  const main = h('span', 'ds-row-main');
  main.append(h('strong', 'ds-row-title', row.title), h('span', 'ds-row-meta', [row.company, row.kind === 'program' ? 'Summer program' : 'Internship'].filter(Boolean).join(' · ')));
  a.append(dot, main);
  a.addEventListener('click', (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    openListing(itemOf(row), { from: 'city', returnFocus: a });
  });
  li.append(a, saveButton(row));
  return li;
}

function stat(n, label) {
  const d = h('div', 'lp-stat');
  const v = h('strong', 'ds-num', n == null ? '·' : num(n));
  d.append(v, h('span', null, label));
  return d;
}

/** A lit city: counts by kind, three real openings with Save, and "See all in {city}". */
export async function openCitySheet({ city, state, counts = null } = {}, from = null) {
  if (!city) return;
  moment('peek', { from: 'city' });
  const title = h('h2', 'lp-sheet-title', [city, state].filter(Boolean).join(', '));
  title.id = 'lp-sheet-title';
  const stats = h('div', 'lp-stats');
  const fill = (c) => {
    stats.replaceChildren(stat(c.internship, 'internships'), stat(c.program, 'summer programs'));
    if (c.lab) stats.append(stat(c.lab, 'new labs'));
  };
  fill(counts || { internship: null, program: null, lab: 0 });
  const list = h('ul', 'lp-sheet-list');
  list.setAttribute('aria-busy', 'true');
  for (let i = 0; i < 3; i++) {
    const li = h('li', 'lp-sheet-item is-skel');
    li.append(h('span', 'ds-skel line'));
    list.append(li);
  }
  const all = h('button', 'button block', `See all in ${city}`);
  all.type = 'button';
  all.addEventListener('click', () => {
    dialog?.close();
    searchFor({ q: 'internships', type: 'all', city, state: stateName(state), typeOnce: true });
  });
  const note = h('p', 'lp-sheet-fine', 'Lights are placed at the city, not the street address. Each opening links to its source.');
  open([h('p', 'ds-eyebrow', 'Lit tonight'), title, stats, h('h3', 'lp-sheet-sub', 'Open now'), list, all, note], from);

  const qs = new URLSearchParams({ city, state: stateName(state) });
  const [jobs, research] = await Promise.all([getJSON(`/api/internships?${qs}`), getJSON(`/api/research?${qs}`)]);
  if (!dialog?.open || title.textContent !== [city, state].filter(Boolean).join(', ')) return;
  const rows = [...(jobs?.results || []).map(fromInternship).slice(0, 2), ...(research?.programs?.results || []).map(fromProgram).slice(0, 1)];
  if (rows.length < 3) rows.push(...(jobs?.results || []).map(fromInternship).slice(2, 2 + 3 - rows.length));
  list.removeAttribute('aria-busy');
  if (!counts) fill({ internship: jobs?.total || 0, program: research?.programs?.total || 0, lab: research?.labs?.total || 0 });
  if (!rows.length) list.replaceChildren(h('li', 'lp-sheet-empty', 'Nothing open in the list here right now. Local Scout can look at local websites for you.'));
  else list.replaceChildren(...rows.slice(0, 3).map(itemRow));
}

/** A dark area: say so plainly, and offer Local Scout. */
export function openDarkSheet({ nearest = null } = {}, from = null) {
  const title = h('h2', 'lp-sheet-title', 'Nothing lit near here yet.');
  title.id = 'lp-sheet-title';
  const nodes = [h('p', 'ds-eyebrow', 'A dark area'), title];
  if (nearest?.city) nodes.push(h('p', 'lp-sheet-near', `The nearest lights are in ${nearest.city}${nearest.state ? `, ${nearest.state}` : ''}${nearest.miles ? `, about ${num(nearest.miles)} miles away` : ''}.`));
  nodes.push(h('p', 'lp-sheet-text', 'Job boards miss local places. Local Scout reads the websites of hospitals, labs, local companies, nonprofits and city offices near you, and keeps only the postings that are still open.'));
  const go = h('button', 'button block', 'Scout this area');
  go.type = 'button';
  go.addEventListener('click', () => {
    dialog?.close();
    const p = getState().profile;
    openScoutFor({ field: [p.major, p.interests].filter(Boolean).join(', ').slice(0, 200), city: nearest?.city || p.city || '', state: stateName(nearest?.state) || p.state || '' }, { run: false });
  });
  nodes.push(go, h('p', 'lp-sheet-fine', '4 free searches a month with a free account.'));
  open(nodes, from);
}
