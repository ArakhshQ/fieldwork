// landing/board.js: the "Open now" board on Home. Real rows only: the freshest internships from
// employers' own job boards and summer programs with deadlines read from their own pages.
// The server may already have written up to 6 rows into #home-board-rows (DIRECTION 6.5); this
// module hydrates them (relative times, the listing sheet on click) and flips new rows in.
import { openListing } from '../listing-sheet.js';
import { h, relTime, daysTo, monthDay, splitPlace, morePlaces, programPlace, cleanProgram, getJSON, reduced } from './fx.js';

/** The topics behind the chips. `atlas` is the atlas topic key (DIRECTION 6.4). */
export const TOPICS = {
  software: { label: 'Software', q: 'software', discover: 'software internships' },
  data: { label: 'Data & AI', q: 'data', discover: 'data science internships' },
  engineering: { label: 'Engineering', q: 'engineering', discover: 'engineering internships' },
  biology: { label: 'Biology', q: 'biology', research: 'biology', discover: 'biology research' },
  premed: { label: 'Pre-med', q: 'pre-med', research: 'pre-med', discover: 'pre-med summer programs' },
  business: { label: 'Business', q: 'business', discover: 'business internships' },
  marketing: { label: 'Marketing', q: 'marketing', discover: 'marketing internships' },
  remote: { label: 'Remote', remote: true, discover: 'remote internships' },
};

// ---- Row model --------------------------------------------------------------------------------
const place = (city, state) => [city, state].filter(Boolean).join(', ');

export function fromInternship(r) {
  const p = splitPlace(r.location);
  const more = morePlaces(r.location);
  return {
    id: r.id,
    kind: 'internship',
    title: r.title,
    company: r.company || r.host || '',
    city: p.city,
    state: p.state,
    where: r.remote && !p.city ? 'Remote' : p.city ? place(p.city, p.state) + (more ? ` +${more}` : '') + (r.remote ? ' · or remote' : '') : r.location || '',
    url: r.url,
    postedAt: r.postedAt || r.foundAt || '',
    raw: r,
  };
}
export function fromProgram(r) {
  const p = programPlace(r.snippet);
  return {
    id: r.id,
    kind: 'program',
    title: cleanProgram(r.title),
    company: r.host || r.institution || '',
    city: p.city,
    state: p.state,
    where: place(p.city, p.state),
    url: r.url,
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(r.deadline || '') ? r.deadline : '',
    raw: r,
  };
}
/** atlas `fresh` entries: { id, title, company, city, state, remote, url, postedAt, checkedAt }. */
export function fromFresh(f) {
  return {
    id: f.id,
    kind: 'internship',
    title: f.title,
    company: f.company || '',
    city: f.city || '',
    state: f.state || '',
    where: f.city ? place(f.city, f.state) + (f.remote ? ' · or remote' : '') : f.remote ? 'Remote' : '',
    url: f.url,
    postedAt: f.postedAt || f.checkedAt || '',
    raw: null,
  };
}
/** A row the server wrote into the page. */
function fromDom(li) {
  const a = li.querySelector('a');
  const meta = li.querySelector('.ds-row-meta')?.textContent || '';
  const [company = '', where = ''] = meta.split(' · ');
  const p = splitPlace(where);
  return {
    id: li.dataset.id || '',
    kind: li.dataset.kind || 'internship',
    title: li.querySelector('.ds-row-title')?.textContent || '',
    company,
    city: p.city,
    state: p.state,
    where,
    url: a?.href || '',
    postedAt: li.querySelector('time')?.getAttribute('datetime') || '',
    raw: null,
  };
}
/** What the listing sheet and saving get: the API result when we have it, else the row's fields. */
export const itemOf = (row) => row.raw || { id: row.id, title: row.title, company: row.company, host: row.company, city: row.city, state: row.state, location: row.where, url: row.url, kind: row.kind === 'program' ? 'Summer research program' : 'Internship' };

// ---- Rendering --------------------------------------------------------------------------------
function whenNode(row) {
  if (row.kind === 'program') {
    const d = daysTo(row.deadline);
    if (d === null || d < 0) return h('span', 'ds-row-when', 'No date yet');
    if (d <= 14) {
      const b = h('span', 'ds-badge soon lp-due', d === 0 ? 'Due today' : d === 1 ? '1 day' : `${d} days`);
      b.setAttribute('aria-label', `Apply by ${monthDay(new Date(`${row.deadline}T12:00:00`))}, ${d} days left`);
      return b;
    }
    const s = h('span', 'ds-row-when lp-due', `by ${monthDay(new Date(`${row.deadline}T12:00:00`))}`);
    s.setAttribute('aria-label', `Apply by ${monthDay(new Date(`${row.deadline}T12:00:00`))}`);
    return s;
  }
  const t = h('time', 'ds-row-when ds-num', relTime(row.postedAt));
  if (row.postedAt) {
    t.setAttribute('datetime', row.postedAt);
    t.title = `Posted ${monthDay(new Date(row.postedAt))}`;
  }
  return t;
}

export function rowNode(row, i = 0) {
  const li = h('li', 'ds-row');
  li.dataset.kind = row.kind;
  li.dataset.id = row.id || '';
  li.style.setProperty('--i', String(i));
  const a = h('a', 'ds-row-link');
  a.href = row.url || '#discover';
  if (row.url) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  const dot = h('span', `ds-live${row.kind === 'program' ? ' lp-prog' : ''}`);
  dot.setAttribute('aria-hidden', 'true');
  const main = h('span', 'ds-row-main');
  main.append(h('strong', 'ds-row-title', row.title), h('span', 'ds-row-meta', [row.company, row.where].filter(Boolean).join(' · ')));
  a.append(dot, main, whenNode(row));
  li.append(a);
  bindRow(li, row);
  return li;
}

const bound = new WeakSet();
function bindRow(li, row) {
  if (bound.has(li)) return;
  bound.add(li);
  const a = li.querySelector('a');
  if (!a) return;
  a.addEventListener('click', (e) => {
    // Middle-click, ⌘/Ctrl-click and Shift keep the employer's own link.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openListing(itemOf(row), { from: 'home', returnFocus: a });
  });
}

/** Rows the server rendered: give them relative times and the listing sheet. Returns their models. */
export function hydrateServerRows(list) {
  const rows = [];
  for (const li of list.querySelectorAll(':scope > li.ds-row')) {
    const row = fromDom(li);
    const t = li.querySelector('time.ds-row-when');
    if (t && row.postedAt) {
      t.textContent = relTime(row.postedAt);
      t.title = `Posted ${monthDay(new Date(row.postedAt))}`;
    }
    bindRow(li, row);
    rows.push(row);
  }
  return rows;
}

function emptyNode(text) {
  const li = h('li', 'ds-row lp-row-empty');
  const body = h('div', 'ds-row-body');
  const dot = h('span', 'ds-live off');
  dot.setAttribute('aria-hidden', 'true');
  body.append(dot, h('span', 'ds-row-meta', text));
  li.append(body);
  return li;
}

let flipToken = 0;
/** Swap the board's rows: the old ones fade out, the new ones flip in once (45 ms stagger). */
export function flipRows(list, rows, { empty = 'Nothing lit for that yet. Try another topic.' } = {}) {
  const token = ++flipToken;
  const next = rows.length ? rows.map((r, i) => rowNode(r, i)) : [emptyNode(empty)];
  if (reduced() || !list.children.length) {
    list.replaceChildren(...next);
    return Promise.resolve();
  }
  list.classList.add('lp-out');
  return new Promise((done) =>
    setTimeout(() => {
      if (token !== flipToken) return done();
      list.classList.remove('lp-out');
      for (const n of next) n.classList.add('is-flip');
      list.replaceChildren(...next);
      done();
    }, 200),
  );
}

// ---- Data -------------------------------------------------------------------------------------
const byFresh = (a, b) => (Date.parse(b.postedAt || 0) || 0) - (Date.parse(a.postedAt || 0) || 0);
const byDeadline = (a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999');
const openProgram = (r) => !r.deadline || (daysTo(r.deadline) ?? 0) >= 0;

function interleave(first, second, n) {
  const out = [];
  for (let i = 0; out.length < n && (i < first.length || i < second.length); i++) {
    if (i < first.length) out.push(first[i]);
    if (out.length < n && i < second.length) out.push(second[i]);
  }
  return out;
}
const dedupe = (rows) => {
  const seen = new Set();
  return rows.filter((r) => {
    const k = `${r.title}|${r.company}`.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

const cache = new Map();
function remember(key, value) {
  cache.set(key, value);
  if (cache.size > 50) cache.delete(cache.keys().next().value);
  return value;
}

/** The freshest rows for one topic, and its exact count. Resolves { rows, total, rateLimited }. */
export async function topicRows(key, n = 6) {
  const t = TOPICS[key];
  if (!t) return { rows: [], total: 0 };
  const ck = `topic:${key}`;
  if (cache.has(ck)) return cache.get(ck);
  const qs = new URLSearchParams(t.remote ? { remote: 'true' } : { q: t.q });
  const [jobs, research] = await Promise.all([getJSON(`/api/internships?${qs}`), t.research ? getJSON(`/api/research?${new URLSearchParams({ q: t.research })}`) : null]);
  if (jobs?.rateLimited || research?.rateLimited) return { rows: [], total: 0, rateLimited: true };
  if (!jobs && !research) return { rows: [], total: 0, failed: true };
  const internships = dedupe((jobs?.results || []).map(fromInternship)).sort(byFresh);
  const programs = dedupe((research?.programs?.results || []).map(fromProgram).filter(openProgram)).sort(byDeadline);
  const rows = t.research ? interleave(programs, internships, 12) : internships.slice(0, 12);
  const total = (jobs?.total || 0) + (research?.programs?.total || 0);
  return remember(ck, { rows: rows.slice(0, Math.max(n, 6)), total, items: [...(jobs?.results || []), ...(research?.programs?.results || [])] });
}

const RESEARCHY = /\b(research|reu|lab|labs|program|programs|pre-?med|summer research|phd)\b/i;
const norm = (q) => q.toLowerCase().replace(/\s+/g, ' ').trim();

/** Type-ahead: one request per list, cached by the normalised words. Resolves { rows, total, understood, items }. */
export async function searchRows(q, { signal } = {}) {
  const key = `q:${norm(q)}`;
  if (cache.has(key)) return cache.get(key);
  const qs = new URLSearchParams({ q });
  const [jobs, research] = await Promise.all([getJSON(`/api/internships?${qs}`, { signal }), getJSON(`/api/research?${qs}`, { signal })]);
  if (signal?.aborted) return null;
  if (jobs?.rateLimited || research?.rateLimited) return { rateLimited: true };
  if (!jobs && !research) return { failed: true };
  const internships = dedupe((jobs?.results || []).map(fromInternship));
  const programs = dedupe((research?.programs?.results || []).map(fromProgram).filter(openProgram));
  const rows = RESEARCHY.test(q) ? [...programs.slice(0, 4), ...internships].slice(0, 12) : [...internships.slice(0, 4), ...programs.slice(0, 2), ...internships.slice(4)].slice(0, 12);
  const understood = jobs?.understood || research?.understood || {};
  return remember(key, {
    rows,
    total: (jobs?.total || 0) + (research?.programs?.total || 0),
    understood,
    items: [...(jobs?.results || []).slice(0, 60), ...(research?.programs?.results || []).slice(0, 40)],
  });
}

/** The freshest internships for the board when the server didn't write any. */
export async function freshRows(atlasData) {
  if (atlasData?.fresh?.length) return atlasData.fresh.map(fromFresh);
  const data = await getJSON('/api/internships');
  return dedupe((data?.results || []).map(fromInternship)).sort(byFresh).slice(0, 12);
}

/** Real employer names for the source line: the six well-known ones first when they are in the rows. */
const KNOWN = ['Yale University', 'NVIDIA', 'Mass General Brigham', 'NASA JPL', 'Pfizer', 'Stripe'];
export function sourceNames(rows, max = 6) {
  const names = [...new Set(rows.filter((r) => r.kind === 'internship').map((r) => r.company).filter(Boolean))];
  const known = KNOWN.filter((k) => names.some((n) => n.toLowerCase() === k.toLowerCase()));
  return [...known, ...names.filter((n) => !known.some((k) => k.toLowerCase() === n.toLowerCase()))].slice(0, max);
}

