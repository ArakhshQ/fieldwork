// Discover: the sentence-style search, its pickers, filters and results.
import { $, el, toast, US_STATES, stateAbbr, reducedMotion, closeOnBackdrop, ago } from './ui.js';
import { getState } from './store.js';
import { opportunityCard, cardSkeleton } from './cards.js';
import { placeOf, deadlineOf } from './facts.js';
import { moment } from './moments.js';
import { icon } from './icons.js';
import { isPro, proHeaders } from './pro.js';
import { createScout, takeScoutHandoff } from './studio.js';
import { paintCampusStrip } from './campus.js';
import { voiceButton } from './voice.js';
import { signInDialog } from './profile.js';
import { noteTool } from './visit.js';

const TYPES = [
  ['all', 'research or internships'],
  ['research', 'research'],
  ['internship', 'an internship'],
];
const SEASONS = [
  ['', 'at any time'],
  ['Spring 2027', 'for spring 2027'],
  ['Summer 2027', 'for summer 2027'],
  ['Fall 2027', 'for fall 2027'],
  ['Year-round', 'year-round'],
];
const RADII = [0, 10, 25, 50, 100];
const EXAMPLES = ['biomedical engineering', 'marine biology', 'data science', 'public policy', 'chemistry', 'film production'];

const blank = () => ({
  type: 'all',
  city: '',
  state: '',
  radius: 0,
  season: '',
  paid: false,
  remote: false,
  noExperience: false,
  international: false,
  housing: false,
  level: '',
  duration: '',
  social: false,
});
const prefs = blank();
const refine = { open: false, funding: false, official: false, closed: false };
let lastQuery = null;
// What the last search read out of the typed words ("in Boston", "summer 2027"), so the next one starts clean.
let fromWords = {};
let loading = false;

// ---- Sentence ------------------------------------------------------------
function placePhrase() {
  const st = prefs.state ? stateAbbr(prefs.state) : '';
  if (prefs.city) {
    const where = [prefs.city, st].filter(Boolean).join(', ');
    return prefs.radius ? `within ${prefs.radius} miles of ${where}` : `near ${where}`;
  }
  if (prefs.state) return `in ${prefs.state}`;
  return 'anywhere';
}

const seasonPhrase = () => SEASONS.find(([v]) => v === prefs.season)?.[1] || `for ${prefs.season.toLowerCase()}`;

/** Show what the server understood from the words in the sentence's own slots, where it can be changed. */
function showUnderstood(found = {}) {
  for (const k of ['city', 'state', 'season', 'remote'])
    if (found[k] && !prefs[k]) prefs[k] = fromWords[k] = found[k];
  if (lastQuery) Object.assign(lastQuery, { city: prefs.city, state: prefs.state, season: prefs.season, remote: prefs.remote });
  renderSentence();
}

/** "internships" or "research" in the words sets what to look for, unless it was already chosen. */
function typeFromWords(q) {
  const job = /\b(internships?|interns?|co-?ops?)\b/i.test(q);
  const lab = /\b(research|reus?|labs?)\b/i.test(q);
  return job === lab ? 'all' : job ? 'internship' : 'research';
}

function renderSentence() {
  $('slot-type').textContent = TYPES.find(([v]) => v === prefs.type)[1];
  $('slot-place').textContent = placePhrase();
  $('slot-season').textContent = seasonPhrase();
  for (const chip of document.querySelectorAll('[data-flag]'))
    chip.setAttribute('aria-pressed', String(!!prefs[chip.dataset.flag]));
  sizeQuery();
}

function sizeQuery() {
  const q = $('query');
  const len = Math.max(q.value ? q.value.length : q.placeholder.length, 6);
  q.style.width = `calc(${len}ch + 0.6em)`;
}

// ---- Pickers ---------------------------------------------------------------
let openSlot = null;

function closePicker(returnFocus = true) {
  const picker = $('picker');
  if (picker.hidden) return;
  picker.hidden = true;
  if (openSlot) {
    openSlot.setAttribute('aria-expanded', 'false');
    if (returnFocus) openSlot.focus();
  }
  openSlot = null;
}

function optionList(options, current, onPick) {
  const list = el('div', null, 'picker-options');
  for (const [value, label] of options) {
    const b = el('button', label, 'picker-option');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(value === current));
    b.addEventListener('click', () => onPick(value));
    list.append(b);
  }
  return list;
}

function buildPlacePicker(picker) {
  const city = el('input');
  city.maxLength = 80;
  city.placeholder = 'e.g. Boston, or Texas';
  city.value = prefs.city ? [prefs.city, prefs.state ? stateAbbr(prefs.state) : ''].filter(Boolean).join(', ') : prefs.state;
  const radii = el('div', null, 'radius');
  let radius = prefs.radius;
  const paint = () => {
    for (const b of radii.children) b.setAttribute('aria-pressed', String(Number(b.dataset.r) === radius));
    radii.hidden = !city.value.trim() || US_STATES.some(([code, name]) => [code.toLowerCase(), name.toLowerCase()].includes(city.value.trim().toLowerCase()));
  };
  for (const r of RADII) {
    const b = el('button', r ? `${r} mi` : 'Any', 'chip small');
    b.type = 'button';
    b.dataset.r = r;
    b.addEventListener('click', () => {
      radius = r;
      paint();
    });
    radii.append(b);
  }
  city.addEventListener('input', paint);
  paint();

  const apply = el('button', 'Use this place', 'button small');
  apply.type = 'button';
  apply.addEventListener('click', async () => {
    const typed = city.value.trim();
    // The server knows the towns: "Boston" → Boston, Massachusetts; "Texas" → the whole state.
    const t = typed ? await fetch(`/api/place?q=${encodeURIComponent(typed)}`).then((r) => r.json()).catch(() => null) : null;
    if (typed && t?.many && !t.state) return toast(`More than one state has a ${t.city}. Add the state, like “${t.city}, IL”.`);
    prefs.city = t ? t.city : typed;
    prefs.state = t?.stateName || '';
    prefs.radius = prefs.city ? radius : 0;
    renderSentence();
    closePicker();
  });
  const anywhere = el('button', 'Anywhere', 'link-button');
  anywhere.type = 'button';
  anywhere.addEventListener('click', () => {
    Object.assign(prefs, { city: '', state: '', radius: 0 });
    renderSentence();
    closePicker();
  });
  const cityLabel = el('label', 'Town or state');
  cityLabel.append(city);
  const actions = el('div', null, 'picker-actions');
  actions.append(apply, anywhere);
  picker.append(el('p', 'Where?', 'picker-title'), cityLabel, radii, actions);
  for (const input of [city])
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        apply.click();
      }
    });
  return city;
}

function openPicker(slot) {
  const picker = $('picker');
  if (openSlot === slot) return closePicker();
  closePicker(false);
  openSlot = slot;
  slot.setAttribute('aria-expanded', 'true');
  picker.replaceChildren();
  picker.setAttribute('aria-label', slot.dataset.picker === 'place' ? 'Choose a place' : 'Choose an option');
  let first;
  if (slot.dataset.picker === 'type') {
    picker.append(
      el('p', 'Looking for', 'picker-title'),
      optionList(TYPES, prefs.type, (v) => {
        prefs.type = v;
        renderSentence();
        closePicker();
      }),
    );
  } else if (slot.dataset.picker === 'season') {
    picker.append(
      el('p', 'When?', 'picker-title'),
      optionList(SEASONS, prefs.season, (v) => {
        prefs.season = v;
        renderSentence();
        closePicker();
      }),
    );
  } else {
    first = buildPlacePicker(picker);
  }
  picker.hidden = false;
  if (!matchMedia('(max-width: 640px)').matches) {
    const r = slot.getBoundingClientRect();
    const width = picker.offsetWidth;
    const left = Math.min(Math.max(12, r.left + window.scrollX), window.scrollX + innerWidth - width - 12);
    picker.style.left = `${left}px`;
    picker.style.top = `${r.bottom + window.scrollY + 8}px`;
  } else {
    picker.style.left = picker.style.top = '';
  }
  (first || picker.querySelector('button[aria-pressed="true"]') || picker.querySelector('button, input'))?.focus();
}

// ---- Search ----------------------------------------------------------------
// Three free catalogs refreshed on a schedule (internship postings, research
// programs, newly funded labs) answer instantly; the web search adds anything
// newer or smaller, live, for research and on request for internships.
let config = { searchConfigured: false, internships: { size: 0 }, research: { programs: 0, labs: 0 } };
let listings = [];
let research = { programs: [], labs: [] };
let web = { state: 'idle', results: [], error: '', queries: [], warnings: '' };
const SHOW_STEP = { listings: 9, programs: 6, labs: 6, web: 24 };
let shownCount = { ...SHOW_STEP };
let counts = null; // what's actually shown after filters, for the status line
let failed = { listings: false, research: false }; // a catalog that didn't answer: an error with Retry
let placeFilter = null; // a place picked in "Where these are": { city, state, text } or { remote: true }
let atlas = null; // the results map (landing/atlas.js, strip mode), once mounted

function searchInput() {
  return {
    q: $('query').value,
    type: prefs.type,
    city: prefs.city,
    state: prefs.state,
    radius: prefs.radius,
    season: prefs.season,
    remote: prefs.remote,
    paid: prefs.paid,
    housing: prefs.housing,
    international: prefs.international,
    experience: prefs.noExperience ? 'No experience required' : '',
    level: prefs.level,
    duration: prefs.duration,
    social: prefs.social,
  };
}

function skeletons(n = 6) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(cardSkeleton(i));
  return out;
}

const internshipsReady = () => (config.internships?.size || 0) > 0;
const researchReady = () => (config.research?.programs || 0) + (config.research?.labs || 0) > 0;

function catalogParams(input) {
  return new URLSearchParams({
    q: input.q,
    city: input.city,
    state: input.state,
    radius: String(input.radius || ''),
    remote: String(!!input.remote),
    season: input.season,
    level: input.level || getState().profile.level || '',
  });
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Search failed.');
  return data;
}

async function runWeb(input) {
  web = { state: 'loading', results: [], error: '', queries: [], warnings: '', started: Date.now() };
  renderResults();
  const timer = setInterval(renderStatus, 1000);
  try {
    const res = await fetch('/api/search', {
      method: 'POST',
      headers: { ...(await proHeaders()), 'X-Search-Access-Code': $('access-code').value },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(65000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Web search could not complete. Try again.');
    web = {
      state: 'done',
      results: Array.isArray(data.results) ? data.results : [],
      error: '',
      queries: data.queries || [],
      warnings: [...(data.warnings || []), data.notice].filter(Boolean).join(' '),
    };
  } catch (e) {
    web = {
      state: 'error',
      results: [],
      error: e.name === 'TimeoutError' ? 'The web search took too long. Try a narrower sentence.' : e.message,
      queries: [],
      warnings: '',
    };
  } finally {
    clearInterval(timer);
  }
  renderResults();
}

/** typeOnce: "internship" or "research" came with the link, so it lasts for this search only. */
/** The results are what they asked for: if the page is still above them, go there. */
function toResults() {
  const top = document.querySelector('.results').getBoundingClientRect().top;
  if (top > innerHeight * 0.5) document.querySelector('.results').scrollIntoView({ behavior: 'auto', block: 'start' });
}

async function runSearch({ typeOnce = false } = {}) {
  if (loading) return;
  for (const [k, v] of Object.entries(fromWords)) if (prefs[k] === v) prefs[k] = blank()[k];
  fromWords = typeOnce && prefs.type !== 'all' ? { type: prefs.type } : {};
  if (prefs.type === 'all' && typeFromWords($('query').value) !== 'all') prefs.type = fromWords.type = typeFromWords($('query').value);
  // "near me" means the place in their profile, when there is one.
  const home = getState().profile;
  if (!prefs.city && !prefs.state && home.city && /\bnear(by| me)\b/i.test($('query').value)) {
    prefs.city = fromWords.city = home.city;
    prefs.state = fromWords.state = home.state || '';
  }
  renderSentence();
  const input = searchInput();
  if (input.q.trim().length < 2) {
    $('query').focus();
    toast('Write a field, role or interest first.');
    return;
  }
  loading = true;
  lastQuery = input;
  rememberSearch(input);
  listings = [];
  research = { programs: [], labs: [] };
  web = { state: 'idle', results: [], error: '', queries: [], warnings: '' };
  shownCount = { ...SHOW_STEP };
  counts = null;
  failed = { listings: false, research: false };
  placeFilter = null;
  atlas?.clearResults();
  $('results-side').hidden = true;
  $('understood').hidden = true;
  $('starters').hidden = true;
  $('empty').hidden = true;
  $('submit').disabled = true;
  $('result-title').textContent = 'Searching…';
  $('status').textContent = '';
  $('cards').replaceChildren(...skeletons());
  paintCampusStrip($('campus-strip'), input.q);
  document.querySelector('.results').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });

  const useInternships = input.type !== 'research' && internshipsReady();
  const useResearch = input.type !== 'internship' && researchReady();
  // The live web search costs money per query, so it runs for Pro (free search uses the catalogs).
  const useWeb = config.searchConfigured && (isPro() || config.freeWebSearch) && (input.type !== 'internship' || !useInternships);
  const jobs = [];
  const params = catalogParams(input);
  if (useInternships)
    jobs.push(
      getJson('/api/internships?' + params)
        .then((d) => {
          listings = d.results || [];
          showUnderstood(d.understood);
        })
        .catch(() => {
          listings = [];
          failed.listings = true;
        })
        .then(renderResults),
    );
  if (useResearch)
    jobs.push(
      getJson('/api/research?' + params)
        .then((d) => {
          research = { programs: d.programs?.results || [], labs: d.labs?.results || [] };
          showUnderstood(d.understood);
        })
        .catch(() => {
          research = { programs: [], labs: [] };
          failed.research = true;
        })
        .then(renderResults),
    );
  if (useWeb) jobs.push(runWeb(input));
  if (!jobs.length)
    web = { state: 'error', results: [], error: 'Search is unavailable right now. Try again later.', queries: [], warnings: '' };
  await Promise.all(jobs);
  loading = false;
  $('submit').disabled = false;
  renderResults();
  toResults();
  const found = listings.length + research.programs.length + research.labs.length + web.results.length;
  if (found) moment('search', { from: 'discover' });
  const kind = { internship: 'internships', research: 'research' }[input.type] || 'everything';
  noteTool(`Search: ${kind}, ${found} ${found === 1 ? 'result' : 'results'}`, found || web.state !== 'error' ? 'ok' : 'failed');
}

function renderStatus() {
  if (!lastQuery) return;
  const parts = [];
  const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  const c = counts || { listings: listings.length, programs: research.programs.length, labs: research.labs.length, web: web.results.length };
  if (c.listings) parts.push(n(c.listings, 'live internship posting', 'live internship postings'));
  if (c.programs) parts.push(n(c.programs, 'research program', 'research programs'));
  if (c.labs) parts.push(n(c.labs, 'newly funded lab', 'newly funded labs'));
  if (web.state === 'loading') {
    const secs = web.started ? ` (${Math.floor((Date.now() - web.started) / 1000)}s)` : '';
    parts.push(`still searching the web${secs}`);
  } else if (web.state === 'done') parts.push(n(c.web, 'page from the web', 'pages from the web'));
  const where = [
    TYPES.find(([v]) => v === lastQuery.type)[1],
    placePhrase(),
    seasonPhrase(),
  ].join(', ');
  const text = (parts.length ? parts.join(', ') + '. ' : '') + `Looking for ${where}.`;
  $('status').textContent = text.charAt(0).toUpperCase() + text.slice(1);
}

function passes(r) {
  return (
    (!refine.open || ['open_signal', 'live_posting', 'active_award'].includes(r.status)) &&
    (refine.closed || r.status !== 'closed_signal') &&
    (!refine.funding || !!r.fundingEvidence) &&
    (!refine.official || r.officialHint) &&
    (!placeFilter || samePlace(r, placeFilter))
  );
}

function samePlace(r, want) {
  const p = placeOf(r);
  if (want.remote) return !!(p?.remote || r.remote);
  return !!p && p.city === want.city && p.state === want.state;
}

function sorted(list) {
  const out = list.filter(passes);
  const sort = $('sort').value;
  if (sort === 'title') out.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === 'deadline') {
    const left = (r) => {
      const d = deadlineOf(r);
      return d && !d.passed ? d.days : 1e6;
    };
    out.sort((a, b) => left(a) - left(b));
  }
  if (sort === 'source') out.sort((a, b) => Number(!!b.officialHint) - Number(!!a.officialHint));
  return out;
}

function groupHead(title, note, count, key) {
  const head = el('div', null, `group-head g-${key}`);
  const h = el('h3');
  h.append(el('span', null, `group-dot g-${key}`), el('span', title), el('span', count.toLocaleString(), 'group-count ds-num'));
  head.append(h, el('p', note, 'fine'));
  return head;
}

// ---- What the search is using, as removable tokens -------------------------------------
const FLAG_LABELS = { paid: 'Paid or funded', remote: 'Remote OK', noExperience: 'No experience needed', international: 'Open to international students', housing: 'Housing provided' };

/** Take a phrase the server read from the words ("in Boston") back out of the typed words. */
function dropFromWords(value) {
  const q = $('query');
  const words = String(value || '').trim();
  if (!words) return;
  const esc = words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  q.value = q.value.replace(new RegExp(`\\s*\\b(?:in|near|around|at|for)?\\s*${esc}\\b`, 'i'), '').replace(/\s{2,}/g, ' ').trim();
}

function renderTokens() {
  const box = $('understood');
  if (!box) return;
  if (!lastQuery) {
    box.hidden = true;
    return;
  }
  const tokens = [];
  const add = (label, onRemove, from = false) => tokens.push({ label, onRemove, from });
  const rerun = () => {
    renderSentence();
    runSearch();
  };
  if (prefs.type !== 'all') add(prefs.type === 'research' ? 'Research only' : 'Internships only', () => ((prefs.type = 'all'), delete fromWords.type, rerun()), fromWords.type === prefs.type);
  if (prefs.city || prefs.state) {
    const from = !!(fromWords.city || fromWords.state);
    add(placePhrase(), () => {
      if (from) dropFromWords(prefs.city || prefs.state);
      Object.assign(prefs, { city: '', state: '', radius: 0 });
      delete fromWords.city;
      delete fromWords.state;
      rerun();
    }, from);
  }
  if (prefs.season) {
    const from = fromWords.season === prefs.season;
    add(seasonPhrase(), () => {
      if (from) dropFromWords(prefs.season.split(' ')[0]);
      prefs.season = '';
      delete fromWords.season;
      rerun();
    }, from);
  }
  for (const [k, label] of Object.entries(FLAG_LABELS))
    if (prefs[k]) {
      const from = k === 'remote' && fromWords.remote === true;
      add(label, () => {
        if (from) dropFromWords('remote');
        prefs[k] = false;
        delete fromWords[k];
        rerun();
      }, from);
    }
  if (prefs.level) add(prefs.level, () => ((prefs.level = ''), rerun()));
  if (prefs.duration) add(prefs.duration, () => ((prefs.duration = ''), rerun()));
  if (placeFilter)
    add(placeFilter.remote ? 'Only remote' : `Only ${placeFilter.text}`, () => {
      placeFilter = null;
      renderResults();
    });
  box.hidden = !tokens.length;
  if (!tokens.length) return box.replaceChildren();
  const label = el('span', 'Using', 'tokens-label');
  const list = tokens.map((t) => {
    const b = el('button', null, `token${t.from ? ' from-words' : ''}`);
    b.type = 'button';
    b.setAttribute('aria-label', `Remove: ${t.label}`);
    b.title = t.from ? 'Read from your words. Remove it' : 'Remove it';
    b.append(el('span', t.label), icon('x', 'icon token-x'));
    b.addEventListener('click', t.onRemove);
    return b;
  });
  box.replaceChildren(label, ...list);
}

// ---- Where these are: the map strip and the places list ---------------------------------
let atlasTried = false;
let mapItems = [];

async function ensureAtlas() {
  if (atlasTried) return;
  atlasTried = true;
  try {
    const mod = await import('./landing/atlas.js');
    const host = $('results-atlas');
    const a = mod.mountAtlas(host, { mode: 'strip', data: mod.loadAtlasData(), interactive: true });
    const { renderer } = await a.ready;
    if (renderer === 'none') {
      a.destroy();
      return;
    }
    atlas = a;
    $('results-map').hidden = false;
    atlas.showResults(mapItems);
    // A tap on a lit city narrows the list to it.
    host.addEventListener('atlas:city', (e) => {
      const { city, state } = e.detail || {};
      if (!city) return;
      const st = state && state.length === 2 ? state : stateAbbr(state || '');
      placeFilter = { city, state: st, text: `${city}, ${st}` };
      renderResults();
    });
  } catch {
    atlas = null;
  }
}

function renderWhere(items, groups) {
  const side = $('results-side');
  const box = $('results-where');
  if (!side || !box) return;
  mapItems = items;
  side.hidden = !items.length && !placeFilter;
  if (side.hidden) return;
  if (atlas) atlas.showResults(items);
  else ensureAtlas();
  const byPlace = new Map();
  let remote = 0;
  let unknown = 0;
  for (const r of items) {
    const p = placeOf(r);
    if (p?.remote || r.remote) remote++;
    if (!p || !p.city) {
      if (!(p?.remote || r.remote)) unknown++;
      continue;
    }
    const key = `${p.city}|${p.state}`;
    const cur = byPlace.get(key) || { city: p.city, state: p.state, text: `${p.city}, ${p.state}`, n: 0 };
    cur.n++;
    byPlace.set(key, cur);
  }
  const top = [...byPlace.values()].sort((a, b) => b.n - a.n).slice(0, 7);
  const max = Math.max(1, ...top.map((t) => t.n), remote);

  // The tally: thin numerals beside bold words.
  const tally = el('div', null, 'where-tally');
  const kinds = [
    ['listings', 'internships', 'internship'],
    ['programs', 'summer programs', 'summer program'],
    ['labs', 'new labs', 'new lab'],
    ['web', 'from the web', 'from the web'],
  ];
  for (const [key, many, one] of kinds) {
    const n = groups.find((g) => g.key === key)?.items.length || 0;
    if (!n) continue;
    const row = el('p', null, `tally-row g-${key}`);
    row.append(el('span', n.toLocaleString(), 'tally-n ds-num'), el('span', n === 1 ? one : many, 'tally-label'));
    tally.append(row);
  }

  const head = el('h3', 'Where these are', 'ds-eyebrow where-head');
  const list = el('ol', null, 'where-list');
  const row = (label, n, pick, on) => {
    const li = el('li');
    const b = el('button', null, 'where-row');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(!!on));
    const bar = el('span', null, 'where-bar');
    bar.style.setProperty('--w', `${Math.max(4, Math.round((n / max) * 100))}%`);
    b.append(el('span', label, 'where-name'), bar, el('span', n.toLocaleString(), 'where-n ds-num'));
    b.addEventListener('click', () => {
      placeFilter = on ? null : pick;
      renderResults();
      if (!on) document.querySelector('.results-head')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    });
    li.append(b);
    return li;
  };
  for (const t of top) list.append(row(t.text, t.n, { city: t.city, state: t.state, text: t.text }, placeFilter && !placeFilter.remote && placeFilter.city === t.city && placeFilter.state === t.state));
  if (remote) list.append(row('Remote', remote, { remote: true }, !!placeFilter?.remote));
  const parts = [tally, head, list];
  if (unknown) parts.push(el('p', `${unknown.toLocaleString()} without a stated place.`, 'fine where-note'));
  parts.push(el('p', placeFilter ? 'Tap the place again to see every result.' : 'Tap a place to see only its listings.', 'fine where-hint'));
  box.replaceChildren(...parts);
}

/** "119 open for “biology”" in the results heading, the number in thin numerals. */
function paintTitle(total, waiting) {
  const t = $('result-title');
  if (waiting) {
    t.textContent = 'Searching…';
    return;
  }
  const q = lastQuery.q.trim();
  t.replaceChildren(el('span', total.toLocaleString(), 'rt-count ds-num'), el('span', ` ${total === 1 ? 'result' : 'results'} for `, 'rt-words'), el('span', `“${q}”`, 'rt-q'));
}

function emptyAction(label, onClick, cls = 'button') {
  const b = el('button', label, cls);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function renderResults() {
  const cards = $('cards');
  if (!lastQuery) return;
  const seen = new Set();
  const dedupe = (list) => list.filter((r) => (seen.has(r.url) ? false : seen.add(r.url)));
  const groups = [
    {
      key: 'listings',
      title: 'Live internship postings',
      note: `Open roles on employer job boards. Checked ${ago(config.internships?.generatedAt)}.`,
      items: sorted(dedupe(listings)),
    },
    {
      key: 'programs',
      title: 'Research programs',
      note: `Programs with current NSF or NIH funding, including REU summer sites. Updated ${ago(config.research?.generatedAt)}.`,
      items: sorted(dedupe(research.programs)),
    },
    {
      key: 'labs',
      title: 'Labs with new funding',
      note: 'Professors who won a research grant in the last four months. They rarely post openings, so a short, specific email is the way in.',
      items: refine.open ? [] : sorted(dedupe(research.labs)),
    },
    {
      key: 'web',
      title: 'From the web',
      note: 'Pages found just now. Check each one for current dates.',
      items: sorted(dedupe(web.results)),
    },
  ];
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  counts = Object.fromEntries(groups.map((g) => [g.key, g.items.length]));
  const anyRaw = listings.length + research.programs.length + research.labs.length + web.results.length;
  const waiting = loading && total === 0;

  $('results-tools').hidden = anyRaw === 0;
  paintTitle(total, waiting);
  renderStatus();
  renderTokens();
  $('warnings').textContent = web.state === 'error' ? web.error : web.warnings;
  $('query-list').replaceChildren(...web.queries.map((q) => el('li', q)));
  $('search-details').hidden = !web.queries.length;
  $('web-more').hidden = !(!loading && lastQuery.type === 'internship');
  const place = lastQuery.city || lastQuery.state || '';
  $('web-more-text').textContent = listings.length
    ? `Hospitals, labs, local companies and nonprofits often post only on their own sites. Local Scout searches them all${place ? ` around ${place}` : ''} and checks every posting is open.`
    : `None of the company job boards we track match. Local Scout searches employers’ own sites${place ? ` around ${place}` : ''} and checks every posting is open.`;
  $('web-more-button').querySelector('span:not(.icon)').textContent = place ? `Scout ${lastQuery.city || place}` : 'Scout my area';
  $('web-more-badge').hidden = isPro();

  if (waiting) return; // keep the skeletons
  const prevIds = new Set([...cards.querySelectorAll('.card[data-id]')].map((c) => c.dataset.id));
  const nodes = [];
  let i = 0;
  const onHover = (r) => {
    const p = placeOf(r);
    if (atlas && p?.city) atlas.pulse({ city: p.city, state: p.state });
  };
  for (const g of groups) {
    const webLoading = g.key === 'web' && web.state === 'loading';
    if (!g.items.length && !webLoading) continue;
    nodes.push(groupHead(g.title, g.note, g.items.length, g.key));
    for (const r of g.items.slice(0, shownCount[g.key])) {
      const card = opportunityCard(r, { from: 'discover', onHover });
      card.dataset.id = r.id;
      if (!prevIds.has(r.id)) {
        card.style.setProperty('--i', Math.min(i++, 8));
        card.classList.add('enter');
      }
      nodes.push(card);
    }
    if (g.items.length > shownCount[g.key]) {
      const more = el('button', `Show ${Math.min(SHOW_STEP[g.key] * 2, g.items.length - shownCount[g.key])} more`, 'button ghost show-more');
      more.type = 'button';
      more.addEventListener('click', () => {
        shownCount[g.key] += SHOW_STEP[g.key] * 2;
        renderResults();
      });
      nodes.push(more);
    }
    if (webLoading) nodes.push(...skeletons(3));
  }
  cards.replaceChildren(...nodes);
  // The places list counts every result that passes the other filters, so a picked place can be swapped.
  const keep = placeFilter;
  placeFilter = null;
  const seenAll = new Set();
  const everyItem = [...listings, ...research.programs, ...(refine.open ? [] : research.labs), ...web.results]
    .filter((r) => (seenAll.has(r.url) ? false : seenAll.add(r.url)))
    .filter(passes);
  placeFilter = keep;
  renderWhere(everyItem, groups);
  const empty = !loading && total === 0;
  $('empty').hidden = !empty;
  if (empty) {
    const q = lastQuery.q.trim();
    const broke = (failed.listings || failed.research || web.state === 'error') && !anyRaw;
    const acts = [];
    if (anyRaw) {
      $('empty-title').textContent = 'Nothing matches these filters';
      $('empty-text').textContent = 'Turn off a filter above to see the other results.';
      acts.push(
        emptyAction('Show every result', () => {
          Object.assign(refine, { open: false, funding: false, official: false });
          for (const chip of document.querySelectorAll('[data-refine]')) chip.setAttribute('aria-pressed', 'false');
          placeFilter = null;
          renderResults();
        }),
      );
    } else if (broke && !(failed.listings || failed.research) && web.error) {
      $('empty-title').textContent = 'Search didn’t finish';
      $('empty-text').textContent = web.error;
      acts.push(emptyAction('Try again', () => runSearch()));
    } else if (broke) {
      $('empty-title').textContent = 'Couldn’t reach the list.';
      $('empty-text').textContent = 'Check your connection and try again. Your saved items and applications still work.';
      acts.push(emptyAction('Retry', () => runSearch()));
    } else {
      $('empty-title').textContent = `Nothing open for ‘${q}’ in the list yet.`;
      $('empty-text').textContent = 'Job boards miss local places. Local Scout reads the websites of hospitals, labs, local companies and city offices near you. Or try a broader field or a bigger area.';
      acts.push(emptyAction('Scout my area', () => $('web-more-button').click()));
    }
    $('empty-actions').replaceChildren(...acts);
  }
}

// ---- Recent searches -----------------------------------------------------------
// The last few searches, kept on this device, so a student can run one again with a click.
const RECENT = 'fieldwork-recent-searches';
function recentSearches() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && typeof x.q === 'string') : [];
  } catch {
    return [];
  }
}
function rememberSearch(input) {
  const one = { q: input.q.trim().slice(0, 240), type: input.type, city: input.city || '', state: input.state || '', season: input.season || '', at: Date.now() };
  const same = (x) => x.q.toLowerCase() === one.q.toLowerCase() && x.type === one.type && x.city === one.city && x.state === one.state;
  try {
    localStorage.setItem(RECENT, JSON.stringify([one, ...recentSearches().filter((x) => !same(x))].slice(0, 8)));
  } catch {
    /* storage blocked: no list */
  }
  paintRecent();
}
function paintRecent() {
  const box = $('discover-recent');
  if (!box) return;
  const list = recentSearches();
  box.hidden = !list.length;
  if (!list.length) return;
  const ul = el('ul', null, 'recent-list ds-rail');
  for (const s of list) {
    const where = s.city ? [s.city, s.state ? stateAbbr(s.state) : ''].filter(Boolean).join(', ') : s.state;
    const b = el('button', null, 'recent-item');
    b.type = 'button';
    b.append(icon('refresh', 'icon recent-icon'), el('strong', s.q), el('span', [s.type === 'research' ? 'Research' : s.type === 'internship' ? 'Internships' : '', where].filter(Boolean).join(' · ')));
    b.addEventListener('click', () => {
      applyPreset({ q: s.q, type: s.type, city: s.city, state: s.state, season: s.season });
      runSearch();
    });
    const li = el('li');
    li.append(b);
    ul.append(li);
  }
  const clear = el('button', 'Clear', 'link-button');
  clear.type = 'button';
  clear.addEventListener('click', () => {
    try {
      localStorage.removeItem(RECENT);
    } catch {
      /* nothing to clear */
    }
    paintRecent();
  });
  clear.setAttribute('aria-label', 'Clear recent searches');
  const head = el('div', null, 'recent-head');
  head.append(el('h2', 'Recent', 'ds-eyebrow'), clear);
  box.replaceChildren(head, ul);
}

// ---- Wiring ----------------------------------------------------------------
function applyPreset(p) {
  Object.assign(prefs, blank(), p);
  $('query').value = p.q || '';
  renderSentence();
}

/** Open Discover and run a search, e.g. from a roadmap step. */
export function searchFor({ q = '', type = 'research', city, state, typeOnce = false } = {}) {
  location.hash = '#discover';
  if (TYPES.some(([v]) => v === type)) prefs.type = type;
  if (city !== undefined) prefs.city = city || '';
  if (state !== undefined) prefs.state = state || '';
  $('query').value = String(q).slice(0, 240);
  renderSentence();
  whenShown(() => runSearch({ typeOnce }));
}

/** Run once Discover is on screen: a page that is still sliding in can't scroll to its results. */
function whenShown(fn, tries = 40) {
  setTimeout(() => ($('view-discover').hidden && tries > 0 ? whenShown(fn, tries - 1) : fn()), 60);
}

/** Arriving from a list page or a shared link: /?q=computer+science+internships&type=internship#discover */
export function searchFromAddress() {
  const params = new URLSearchParams(location.search);
  const q = (params.get('q') || '').trim();
  if (q.length < 2 || !location.hash.startsWith('#discover')) return;
  searchFor({ q, type: params.get('type') || 'all', typeOnce: true });
  // Once is enough: a refresh after a different search shouldn't bring this one back.
  history.replaceState(null, '', location.pathname + '#discover');
}

/** Used by shortcut tiles: open Discover set to research or internships. */
export function presetType(type) {
  if (!TYPES.some(([v]) => v === type)) return;
  prefs.type = type;
  renderSentence();
  setTimeout(() => $('query')?.focus({ preventScroll: true }), 80);
}

export function fillFromProfile() {
  const p = getState().profile;
  if (!p.major && !p.interests) {
    location.hash = '#profile';
    toast('Add your field or interests to your profile first.');
    return;
  }
  $('query').value = [p.major, p.interests].filter(Boolean).join(', ').slice(0, 240);
  prefs.city = p.city || '';
  prefs.state = p.state || '';
  prefs.radius = Number(p.radius) || 0;
  prefs.level = p.level || '';
  prefs.remote = p.work === 'Remote';
  renderSentence();
  toast('Filled from your profile. Press Search when ready.');
}

function cyclePlaceholder() {
  if (reducedMotion()) return;
  let i = 0;
  const q = $('query');
  setInterval(() => {
    if (q.value || document.activeElement === q) return;
    i = (i + 1) % EXAMPLES.length;
    q.classList.add('swap');
    setTimeout(() => {
      q.placeholder = EXAMPLES[i];
      sizeQuery();
      q.classList.remove('swap');
    }, 220);
  }, 2800);
}

export function initDiscover() {
  paintRecent();
  $('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    closePicker(false);
    runSearch();
  });
  $('query').addEventListener('input', sizeQuery);
  for (const slot of document.querySelectorAll('.slot')) {
    slot.setAttribute('aria-expanded', 'false');
    slot.addEventListener('click', () => openPicker(slot));
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('picker').hidden) closePicker();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!$('picker').hidden && !$('picker').contains(e.target) && !e.target.closest('.slot')) closePicker(false);
  });
  window.addEventListener('resize', () => closePicker(false));

  for (const chip of document.querySelectorAll('[data-flag]'))
    chip.addEventListener('click', () => {
      prefs[chip.dataset.flag] = !prefs[chip.dataset.flag];
      renderSentence();
    });
  for (const chip of document.querySelectorAll('[data-refine]'))
    chip.addEventListener('click', () => {
      refine[chip.dataset.refine] = !refine[chip.dataset.refine];
      chip.setAttribute('aria-pressed', String(refine[chip.dataset.refine]));
      renderResults();
    });
  $('sort').addEventListener('change', () => renderResults());

  for (const b of document.querySelectorAll('[data-preset]'))
    b.addEventListener('click', () => {
      applyPreset(JSON.parse(b.dataset.preset));
      runSearch();
    });
  $('use-profile').addEventListener('click', fillFromProfile);
  for (const b of document.querySelectorAll('.search-mode'))
    b.addEventListener('click', () => {
      setMode(b.dataset.mode);
      if (b.dataset.mode === 'find') {
        $('search-form').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
        $('query').focus({ preventScroll: true });
      } else $('discover-scout').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    });
  // Say the search: set to research or internships by the sentence's first slot.
  $('submit').before(
    voiceButton({
      mode: () => (prefs.type === 'research' ? 'research' : 'internships'),
      className: 'sentence-voice',
      onResult: (v, { run }) => {
        Object.assign(prefs, blank(), {
          type: TYPES.some(([t]) => t === v.type) ? v.type : prefs.type,
          city: v.city || '',
          state: v.state || '',
          radius: RADII.includes(v.radius) ? v.radius : 0,
          season: SEASONS.some(([s]) => s === v.season) ? v.season : '',
          level: v.level || '',
          remote: !!v.remote,
          paid: !!v.paid,
        });
        $('query').value = String(v.q || '').slice(0, 240);
        renderSentence();
        if (run) runSearch();
        else $('query').focus();
      },
      onNeedSignIn: () =>
        signInDialog({ title: 'Sign in to search by voice', why: 'Try voice search free with an Internium account: say what you want and where. Pro has unlimited voice search.' }),
    }),
  );
  // Local Scout lives on Discover too, between the search and the results.
  const scout = createScout({ layout: 'band' });
  $('discover-scout').append(scout.node);
  const pickUpHandoff = () => {
    if (!location.hash.startsWith('#discover')) return;
    const h = takeScoutHandoff();
    if (!h?.wishes) return;
    setMode('scout');
    setTimeout(() => {
      scout.fill(h.wishes, { run: h.run });
      scout.scrollIntoView();
    }, 60);
  };
  window.addEventListener('hashchange', pickUpHandoff);
  window.addEventListener('fieldwork:scout-handoff', pickUpHandoff);
  pickUpHandoff();
  $('web-more-button').addEventListener('click', () => {
    if (!lastQuery) return;
    setMode('scout');
    scout.fill({ city: lastQuery.city, state: lastQuery.state, field: lastQuery.q, radius: lastQuery.radius });
    scout.scrollIntoView();
  });

  // More filters drawer
  const drawer = $('drawer');
  closeOnBackdrop(drawer);
  $('more-filters').addEventListener('click', () => {
    $('f-level').value = prefs.level;
    $('f-duration').value = prefs.duration;
    $('f-social').checked = prefs.social;
    $('f-closed').checked = refine.closed;
    drawer.showModal();
  });
  $('drawer-close').addEventListener('click', () => drawer.close());
  drawer.addEventListener('close', () => {
    prefs.level = $('f-level').value;
    prefs.duration = $('f-duration').value;
    prefs.social = $('f-social').checked;
    refine.closed = $('f-closed').checked;
    const extra = [prefs.level, prefs.duration, prefs.social, refine.closed].filter(Boolean).length;
    $('more-filters').textContent = extra ? `More filters (${extra})` : 'More filters';
    renderResults();
  });
  $('drawer-apply').addEventListener('click', () => drawer.close());
  $('drawer-reset').addEventListener('click', () => {
    Object.assign(prefs, blank());
    Object.assign(refine, { open: false, funding: false, official: false, closed: false });
    for (const chip of document.querySelectorAll('[data-refine]')) chip.setAttribute('aria-pressed', 'false');
    $('sort').value = 'relevance';
    renderSentence();
    drawer.close();
  });

  setMode('find');

  // Phone: the map strip grows to a bigger map on a tap, and back.
  const toggle = $('results-map-toggle');
  toggle.addEventListener('click', () => {
    const big = $('results-map').classList.toggle('big');
    toggle.setAttribute('aria-expanded', String(big));
    toggle.textContent = big ? 'Smaller map' : 'Bigger map';
  });

  renderSentence();
  cyclePlaceholder();
}

/** The two ways to search are a switch: the Local Scout panel shows only when it's chosen. */
function setMode(mode) {
  for (const o of document.querySelectorAll('.search-mode')) o.setAttribute('aria-pressed', String(o.dataset.mode === mode));
  const panel = $('discover-scout');
  if (panel) panel.hidden = mode !== 'scout';
}

/** "2,500+" : live numbers, rounded down, never hard-coded. */
function roundDown(n) {
  if (!n) return '';
  if (n < 100) return String(n);
  const step = n >= 1000 ? 100 : 10;
  return `${(Math.floor(n / step) * step).toLocaleString()}+`;
}

/** When the list was last read: "checked today", or the date when it is older than 36 hours. */
function checkedWords(iso) {
  const t = new Date(iso).valueOf();
  if (Number.isNaN(t)) return '';
  if (Date.now() - t < 36 * 3600000) return 'checked today';
  return `checked ${new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

export function setSearchAvailability(c) {
  config = { ...config, ...c };
  // Say how big the instant search is, so it reads differently from Local Scout.
  const jobs = config.internships?.size || 0;
  const programs = (config.research?.programs || 0) + (config.research?.labs || 0);
  const text = document.getElementById('find-mode-text');
  if (text && jobs + programs > 0)
    text.textContent = `${jobs ? `${roundDown(jobs)} internships` : ''}${jobs && programs ? ' and ' : ''}${programs ? `${roundDown(programs)} research programs and labs` : ''}, in seconds.`;
  // The live line above the heading: what's in the list right now.
  const parts = [];
  if (jobs) parts.push(`${roundDown(jobs)} internships`);
  if (config.research?.programs) parts.push(`${roundDown(config.research.programs)} summer programs`);
  if (config.research?.labs) parts.push(`${roundDown(config.research.labs)} new labs`);
  const newest = [config.internships?.generatedAt, config.research?.generatedAt].filter(Boolean).sort().pop();
  const live = $('disc-live');
  if (live && parts.length) {
    $('disc-live-text').textContent = `${parts.join(' · ')}${newest ? ` · ${checkedWords(newest)}` : ''}`;
    live.hidden = false;
  }
  $('setup').hidden = !!config.searchConfigured || internshipsReady() || researchReady();
  $('access').hidden = !config.accessCodeRequired;
}
