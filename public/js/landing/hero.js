// landing/hero.js: screen 1 of Home. The night atlas behind the h1, the search that answers while
// you type, the topic chips that re-light the map, the live counts and the "Open now" board.
// The h1 and the server's board rows are plain HTML (the first paint); everything here is extra.
import { searchFor } from '../discover.js';
import { moment } from '../moments.js';
import { noteTool } from '../visit.js';
import { h, num, roundDown, rollNumber, checkedLine, getJSON, reduced, isPhone, isDesktop, idle, whileVisible } from './fx.js';
import { TOPICS, topicRows, searchRows, freshRows, hydrateServerRows, flipRows, sourceNames } from './board.js';
import { openCitySheet, openDarkSheet } from './sheets.js';
import { mountSoon } from './soon.js';

const $ = (id) => document.getElementById(id);
const PLACEHOLDERS = ['biology research in Boston', 'paid software internship in Austin', 'pre-med summer program', 'marketing internship, remote'];
const LIT_KEY = 'fieldwork-atlas-lit'; // sessionStorage: the atlas already lit up once this visit

const S = {
  topic: null,
  query: '',
  ctl: null,
  data: null,
  totals: null,
  defaultRows: [],
  live: true,
  ac: null,
  lastPeek: 0,
};

const rowsN = () => (isDesktop() ? 6 : 5);

// ---- Atlas data helpers ------------------------------------------------------------------------
/** Count openings per city from the packed points (DIRECTION 6.4): bits 0-13 city, 14-15 kind. */
function cityCounts(data) {
  try {
    if (!data?.points || !Array.isArray(data.cities)) return [];
    const bin = atob(data.points);
    const n = Math.floor(bin.length / 4);
    const out = new Map();
    for (let i = 0; i < n; i++) {
      const v = (bin.charCodeAt(i * 4) | (bin.charCodeAt(i * 4 + 1) << 8) | (bin.charCodeAt(i * 4 + 2) << 16) | (bin.charCodeAt(i * 4 + 3) << 24)) >>> 0;
      const c = v & 0x3fff;
      const kind = (v >>> 14) & 3;
      if (!data.cities[c]) continue;
      const e = out.get(c) || { internship: 0, program: 0, lab: 0 };
      e[['internship', 'program', 'lab'][kind] || 'internship']++;
      out.set(c, e);
    }
    return [...out.entries()]
      .map(([c, counts]) => ({ city: data.cities[c][2], state: data.cities[c][3], counts, total: counts.internship + counts.program }))
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total);
  } catch {
    return [];
  }
}

// ---- Page geometry -----------------------------------------------------------------------------
function mountGeometry(hero) {
  const measure = () => {
    const r = hero.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    hero.style.setProperty('--bleed-l', `${Math.max(0, Math.round(r.left))}px`);
    hero.style.setProperty('--bleed-r', `${Math.max(0, Math.round(vw - r.right))}px`);
    hero.style.setProperty('--bleed-t', `${Math.max(0, Math.round(r.top + scrollY))}px`);
  };
  measure();
  addEventListener('resize', measure, { passive: true });
  addEventListener('load', measure, { once: true });
  document.fonts?.ready?.then(measure).catch(() => {});
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      measure();
    });
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(later).observe(document.body);
  // The top bar goes transparent and the phone dock slides away while the hero is on screen (app-core reads this).
  const root = document.documentElement;
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(
      ([e]) => root.classList.toggle('hero-in-view', !!e && e.isIntersecting && e.intersectionRatio >= 0.2),
      { threshold: [0, 0.2, 0.4] },
    ).observe(hero);
  }
  addEventListener('hashchange', () => {
    if (hero.closest('[hidden]')) root.classList.remove('hero-in-view');
    else requestAnimationFrame(measure);
  });
}

// ---- Live line, readout and board count --------------------------------------------------------
function paintTotals(t) {
  S.totals = t;
  const line = $('home-live-text');
  if (line && (t.internships || t.programs)) {
    const a = h('span', 'ds-num');
    const b = h('span', 'ds-num');
    const parts = [];
    if (t.internships) parts.push(a, document.createTextNode('+ internships'));
    if (t.internships && t.programs) parts.push(document.createTextNode(' · '));
    if (t.programs) parts.push(b, document.createTextNode('+ summer programs'));
    const when = checkedLine(t.checked);
    if (when) parts.push(document.createTextNode(` · ${when}`));
    line.replaceChildren(...parts);
    rollNumber(a, roundDown(t.internships));
    rollNumber(b, roundDown(t.programs));
  }
  const readout = $('home-readout');
  if (readout && t.internships) {
    readout.hidden = false;
    for (const dd of readout.querySelectorAll('[data-total]')) {
      const v = t[dd.dataset.total];
      dd.parentElement.hidden = !v;
      if (v) rollNumber(dd, v, { duration: 1400 });
    }
  }
  if (!S.topic && !S.query && t.internships) setCount(t.internships, 'internships');
}

function setCount(n, label) {
  const node = $('home-board-n');
  if (!node) return;
  if (n == null) {
    node.textContent = '';
    $('home-board-of').textContent = '';
    return;
  }
  rollNumber(node, n);
  $('home-board-of').textContent = label;
}

function setAll(kind, value) {
  const a = $('home-board-all');
  if (!a) return;
  a.dataset.kind = kind;
  a.dataset.value = value || '';
}

// ---- Board states ------------------------------------------------------------------------------
function frameWait(on) {
  $('home-board-frame')?.classList.toggle('is-wait', on);
  $('home-board-rows')?.setAttribute('aria-busy', String(on));
}

function paintSources(rows) {
  const names = sourceNames(rows);
  const src = $('home-board-src');
  if (!src || names.length < 3) return;
  const last = names.pop();
  src.textContent = `Read from employers’ own job boards, including ${names.join(', ')} and ${last}.`;
}

function showDefault() {
  S.topic = null;
  S.query = '';
  pressChip(null);
  tokens(null);
  frameWait(false);
  if (S.defaultRows.length) flipRows($('home-board-rows'), S.defaultRows.slice(0, rowsN()));
  if (S.totals?.internships) setCount(S.totals.internships, 'internships');
  setAll('default');
  S.ctl?.setFilter?.({ topic: null, remote: false });
  S.ctl?.clearResults?.();
  S.ctl?.flyTo?.(null);
}

function pressChip(key) {
  for (const c of document.querySelectorAll('#home-topics [data-topic]')) c.setAttribute('aria-pressed', String(c.dataset.topic === key));
}

function peek(from) {
  const now = Date.now();
  if (now - S.lastPeek < 4000) return;
  S.lastPeek = now;
  moment('peek', { from });
}

/** On phones the board sits under the hero: bring its first rows into view, keeping a slice of the map. */
function bringBoard() {
  if (!isPhone()) return;
  const board = $('home-board');
  const top = board.getBoundingClientRect().top;
  if (top < innerHeight * 0.55) return;
  scrollTo({ top: scrollY + top - innerHeight * 0.34, behavior: reduced() ? 'auto' : 'smooth' });
}

async function pickTopic(key) {
  if (S.topic === key) return showDefault();
  const t = TOPICS[key];
  if (!t) return;
  noteTool('Home topic');
  S.topic = key;
  S.query = '';
  S.ac?.abort();
  tokens(null);
  pressChip(key);
  const res = S.ctl?.setFilter?.(key === 'remote' ? { remote: true, topic: null } : { topic: key, remote: false });
  if (res?.count) setCount(res.count, key === 'remote' ? 'remote' : `in ${t.label}`);
  setAll('topic', key);
  frameWait(true);
  bringBoard();
  const data = await topicRows(key, rowsN());
  if (S.topic !== key) return;
  frameWait(false);
  if (data.rateLimited || data.failed) {
    flipRows($('home-board-rows'), S.defaultRows.slice(0, rowsN()));
    return;
  }
  await flipRows($('home-board-rows'), data.rows.slice(0, rowsN()), { empty: `Nothing lit in ${t.label} right now. Search the whole list, or try Local Scout.` });
  setCount(data.total, key === 'remote' ? 'remote' : `in ${t.label}`);
  peek('chip');
}

function tokens(list) {
  const box = $('home-tokens');
  if (!box) return;
  if (!list?.length) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  box.replaceChildren(h('span', 'lp-tokens-label', 'Reading it as'), ...list.map((t) => h('span', 'lp-token', t)));
  box.hidden = false;
}

const STOP = /\b(internships?|in|near|at|for|the|a|an|and|summer|spring|fall|winter|remote|paid|20\d\d)\b/gi;
function understoodTokens(q, u = {}) {
  let topic = q;
  for (const w of [u.city, u.state, u.season].filter(Boolean)) topic = topic.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), ' ');
  topic = topic.replace(STOP, ' ').replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return [topic, [u.city, u.state].filter(Boolean).join(', '), u.season, u.remote ? 'remote' : ''].filter(Boolean);
}

async function typeAhead(v) {
  if (!S.live) return;
  S.ac?.abort();
  const ac = new AbortController();
  S.ac = ac;
  frameWait(true);
  const res = await searchRows(v, { signal: ac.signal });
  if (!res || ac.signal.aborted) return;
  frameWait(false);
  if (res.rateLimited) {
    S.live = false; // too many requests: stop live updates quietly; Search still works
    return;
  }
  if (res.failed) return;
  S.query = v;
  S.topic = null;
  pressChip(null);
  tokens(understoodTokens(v, res.understood));
  await flipRows($('home-board-rows'), res.rows.slice(0, rowsN()), { empty: `Nothing in the list for “${v}” yet. Press search to look wider.` });
  setCount(res.total, res.total === 1 ? 'match' : 'matches');
  setAll('query', v);
  S.ctl?.showResults?.(res.items || []);
  const u = res.understood || {};
  if (u.city || u.state) S.ctl?.flyTo?.(u.city ? { city: u.city, state: u.state } : { state: u.state });
  if (res.rows.length) peek('type');
}

// ---- The search pill ---------------------------------------------------------------------------
function mountSearch() {
  const q = $('home-q');
  const form = $('home-search');
  if (!q || !form) return;
  let timer = 0;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    const v = q.value.trim();
    ph.classList.toggle('is-off', !!q.value);
    if (v.length < 3) {
      S.ac?.abort();
      frameWait(false);
      if (S.query) showDefault();
      return;
    }
    timer = setTimeout(() => typeAhead(v), 220);
  });
  form.addEventListener('submit', () => {
    clearTimeout(timer);
    S.ac?.abort();
  });

  // The rotating example under the cursor (the real placeholder stays for no-JS and screen readers).
  const ph = $('home-ph');
  ph.textContent = PLACEHOLDERS[0];
  q.setAttribute('placeholder', '');
  q.setAttribute('aria-label', `Search internships and summer research, for example ${PLACEHOLDERS[0]}`);
  form.classList.add('has-ph');
  let n = 0;
  const focusOff = () => ph.classList.toggle('is-off', !!q.value || document.activeElement === q);
  q.addEventListener('focus', focusOff);
  q.addEventListener('blur', focusOff);
  if (!reduced()) {
    let on = true;
    whileVisible(form, (v) => (on = v));
    setInterval(() => {
      if (!on || document.activeElement === q || q.value) return;
      ph.classList.add('is-fade');
      setTimeout(() => {
        n = (n + 1) % PLACEHOLDERS.length;
        ph.textContent = PLACEHOLDERS[n];
        ph.classList.remove('is-fade');
      }, 200);
    }, 3200);
  }

  // "/" focuses the search on Home (desktop), unless someone is typing elsewhere.
  addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if ($('view-home')?.hidden) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
    e.preventDefault();
    q.focus();
  });
}

function mountChips() {
  const rail = $('home-topics');
  if (!rail) return;
  for (const c of rail.querySelectorAll('[data-topic]')) {
    c.setAttribute('role', 'button');
    c.setAttribute('aria-pressed', 'false');
    c.addEventListener('click', (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      pickTopic(c.dataset.topic);
    });
    c.addEventListener('keydown', (e) => {
      if (e.key === ' ') {
        e.preventDefault();
        pickTopic(c.dataset.topic);
      }
    });
  }
  // First visit: the chips fade up after the counter starts (CSS, 40 ms stagger).
  [...rail.children].forEach((c, i) => c.style.setProperty('--i', String(i)));
}

function mountSeeAll() {
  const a = $('home-board-all');
  if (!a) return;
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const kind = a.dataset.kind || 'default';
    if (kind === 'topic' && TOPICS[a.dataset.value]) return searchFor({ q: TOPICS[a.dataset.value].discover, type: 'all', city: '', state: '', typeOnce: true });
    if (kind === 'query' && a.dataset.value) return searchFor({ q: a.dataset.value, type: 'all', city: '', state: '', typeOnce: true });
    searchFor({ q: 'internships', type: 'internship', city: '', state: '' });
  });
}

// ---- Atlas -------------------------------------------------------------------------------------
function mountCities(list) {
  const box = $('home-cities');
  const wrap = $('home-cities-list');
  if (!box || !wrap || !list.length) return;
  wrap.replaceChildren(
    ...list.slice(0, 40).map((c) => {
      const b = h('button', 'lp-city');
      b.type = 'button';
      b.append(h('span', null, `${c.city}, ${c.state}`), h('span', 'ds-num', num(c.total)));
      b.setAttribute('aria-label', `${c.city}, ${c.state}: ${num(c.total)} open`);
      b.addEventListener('click', () => openCitySheet({ city: c.city, state: c.state, counts: c.counts }, b));
      return b;
    }),
  );
  box.hidden = false;
}

function mountAtlasEvents(hero, host) {
  const flash = $('home-flash');
  let px = 0;
  let py = 0;
  hero.addEventListener('pointermove', (e) => {
    const r = hero.getBoundingClientRect();
    px = e.clientX - r.left;
    py = e.clientY - r.top;
    if (flash && !flash.hidden) {
      flash.style.setProperty('--fx', `${Math.round(px)}px`);
      flash.style.setProperty('--fy', `${Math.round(py)}px`);
    }
  }, { passive: true });
  host.addEventListener('atlas:city', (e) => openCitySheet(e.detail || {}, document.activeElement));
  host.addEventListener('atlas:dark', (e) => openDarkSheet(e.detail || {}, document.activeElement));
  host.addEventListener('atlas:hover', (e) => {
    if (!flash || !isDesktop()) return;
    const d = e.detail;
    if (!d || !d.city) {
      flash.hidden = true;
      return;
    }
    flash.textContent = `${d.city} · ${num(d.count)} open`;
    flash.style.setProperty('--fx', `${Math.round(px)}px`);
    flash.style.setProperty('--fy', `${Math.round(py)}px`);
    flash.hidden = false;
  });
  hero.addEventListener('pointerleave', () => flash && (flash.hidden = true));
}

function startAtlas(hero, host, dataP) {
  let first = true;
  try {
    first = !sessionStorage.getItem(LIT_KEY);
    sessionStorage.setItem(LIT_KEY, '1');
  } catch {
    /* storage blocked: light it up each time */
  }
  if (first && !reduced()) hero.classList.add('is-first');
  idle(async () => {
    let mod = null;
    try {
      mod = await import('./atlas.js');
    } catch {
      return; // no atlas: the CSS night stays, chips and board still work
    }
    if (typeof mod?.mountAtlas !== 'function') return;
    try {
      S.ctl = mod.mountAtlas(host, { mode: 'hero', data: dataP, ignite: first && !reduced(), interactive: true });
    } catch {
      S.ctl = null;
      return;
    }
    Promise.resolve(S.ctl?.ready)
      .then((r) => {
        const renderer = r?.renderer || S.ctl?.renderer || 'none';
        hero.dataset.atlas = renderer;
        if (S.topic) S.ctl.setFilter?.(S.topic === 'remote' ? { remote: true } : { topic: S.topic });
      })
      .catch(() => {});
    // Stop drawing while the hero is off screen or Home is hidden.
    whileVisible(hero, (on) => (on ? S.ctl?.resume?.() : S.ctl?.pause?.()));
  }, 1200);
}

// ---- Mount -------------------------------------------------------------------------------------
let mounted = false;
export function mountHero() {
  const hero = $('home-hero');
  const host = $('home-atlas');
  const list = $('home-board-rows');
  if (mounted || !hero || !host || !list) return;
  mounted = true;
  document.documentElement.classList.add('lp-js');
  mountGeometry(hero);
  mountSearch();
  mountChips();
  mountSeeAll();
  mountAtlasEvents(hero, host);

  // The board: what the server wrote, else the freshest rows from the list.
  S.defaultRows = hydrateServerRows(list);
  if (S.defaultRows.length) paintSources(S.defaultRows);

  // The atlas data starts at once; the atlas module itself loads when the browser is idle.
  const dataP = getJSON('/api/atlas', { timeout: 8000 }).then((d) => (d && d.v && d.totals ? d : null));
  startAtlas(hero, host, dataP);

  dataP.then(async (data) => {
    S.data = data;
    if (data) {
      const c = data.checked || {};
      paintTotals({ internships: data.totals.internships, programs: data.totals.programs, labs: data.totals.labs, checked: c.internships || data.generatedAt });
      mountCities(cityCounts(data));
    } else {
      const cfg = await getJSON('/api/config');
      if (cfg) paintTotals({ internships: cfg.internships?.size || 0, programs: cfg.research?.programs || 0, labs: cfg.research?.labs || 0, checked: cfg.internships?.generatedAt });
    }
    mountSoon($('home-soon-list'), data);
    if (!S.defaultRows.length) {
      const rows = await freshRows(data);
      S.defaultRows = rows;
      if (!S.topic && !S.query) {
        if (rows.length) flipRows(list, rows.slice(0, rowsN()));
        else emptyCatalog(list);
      }
      paintSources(rows);
    }
  });
}

/** The list is empty (a fresh deploy): say so, and offer the two things that still work. */
function emptyCatalog(list) {
  const li = h('li', 'ds-row lp-row-empty lp-row-cta');
  const body = h('div', 'ds-row-body');
  const p = h('p', null, 'New postings are on their way. Search the list or check your résumé meanwhile.');
  const go = h('a', 'button small', 'Search the list');
  go.href = '#discover';
  const cv = h('a', 'button small ghost', 'Check my résumé');
  cv.href = '/resume-check';
  body.append(p, go, cv);
  li.append(body);
  list.replaceChildren(li);
}
