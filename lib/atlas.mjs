// The night atlas: one small payload that lets the home page draw every open internship and paid
// summer program as a light on a map of the US (docs/design/DIRECTION.md, sections 6.4 to 6.6).
//
// Built from the catalogs already in memory, so it costs no outside calls. Rebuilt when either
// catalog changes (and once an hour, because "fresh", "closing soon" and "closed" move with the clock).
// No people's names, emails or lab titles go in it: only places, kinds, topics and a few flags.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { project, US_BOX } from '../public/js/geo.js';
import { coordinates, stateCode } from './locations.mjs';
import * as field from './fields.mjs';
import { REU_FIELDS, inField, cleanProgram, cleanSchool, programPath } from './seo.mjs';
import { undergradTitle } from './internships.mjs';

// Index in this list = the topic's value in a point's bits. At most 31 (31 means none).
export const TOPICS = Object.freeze([
  'software', 'data', 'engineering', 'biology', 'premed', 'business', 'marketing',
  'finance', 'design', 'chemistry', 'physics', 'math', 'environment', 'psychology',
]);
const T = Object.fromEntries(TOPICS.map((t, i) => [t, i]));
export const NO_TOPIC = 31;
export const KIND = Object.freeze({ internship: 0, program: 1, lab: 2 });

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const MAX_AGE = 365 * DAY; // posts older than a year are not lit
const FRESH = 72 * HOUR;
const SOON_FLAG_DAYS = 30;
const SOON_LIST_DAYS = 45;
const MARKER = '<!--atlas:board-->';

// ---- Topics -------------------------------------------------------------------------------------

const MEDICAL = /\b(medical|medicine|clinical|health\w*|\w*patholog\w*|surgery|surgical|patient|pharma\w*|nurs\w*)\b/i;
const BIO = /\b(biolog\w*|biotech\w*|life sciences?|genomic\w*|genetic\w*|molecular|immunolog\w*|microbio\w*|biochem\w*|ecolog\w*|bioinformatic\w*)\b/i;
const CHEM = /\bchemi\w*/i;

/** The one topic an internship title is filed under (most specific first). */
export function internshipTopic(title) {
  const t = String(title || '');
  if (MEDICAL.test(t)) return T.premed;
  if (BIO.test(t)) return T.biology;
  if (field.inData(t)) return T.data;
  if (field.inComputerScience(t)) return T.software;
  if (field.inEngineering(t) || field.inElectrical(t) || field.inMechanical(t) || field.inAerospace(t)) return T.engineering;
  if (field.inFinance(t)) return T.finance;
  if (field.inMarketing(t)) return T.marketing;
  if (field.inBusiness(t)) return T.business;
  if (field.inDesign(t)) return T.design;
  if (CHEM.test(t)) return T.chemistry;
  return NO_TOPIC;
}

const HEALTH = /biomedical|public health|\bhealth\b|medical|medicine|clinical|pharma|nursing|cancer|disease/gi;
const DATA_AI = /data scien|machine learning|artificial intelligence|big data|data analytic/gi;
// REU broad fields, in the order a program is filed (the first that matches wins).
const RESEARCH_ORDER = [
  ['computer-science', null],
  ['biology', T.biology],
  ['chemistry', T.chemistry],
  ['physics-astronomy', T.physics],
  ['engineering', T.engineering],
  ['math', T.math],
  ['environmental-science', T.environment],
  ['psychology-neuroscience', T.psychology],
];

/** The topic of a program or lab, from the same field matchers the REU pages use. NIH work is pre-med. */
export function researchTopic(row, { nih = false } = {}) {
  const r = { title: row.title || '', summary: row.summary || row.topics || '' };
  if (inField(r, HEALTH)) return T.premed;
  for (const [key, topic] of RESEARCH_ORDER) {
    const f = REU_FIELDS[key];
    if (!f || !inField(r, f.re)) continue;
    if (key === 'computer-science') return inField(r, DATA_AI) ? T.data : T.software;
    return topic;
  }
  return nih ? T.premed : NO_TOPIC;
}

// ---- Places -------------------------------------------------------------------------------------

const round2 = (n) => Math.round(n * 100) / 100;
const tidyCity = (c) => {
  const s = String(c || '').trim();
  return s && s === s.toLowerCase() ? s.replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase()) : s;
};

function makePlaces() {
  const index = new Map(); // "city|ST" -> i
  const raw = new Map(); // what the record said -> i (most records repeat a few hundred places)
  const list = []; // { lon, lat, city, state, n }
  const resolve = (cityRaw, stateRaw) => {
    const st = stateCode(stateRaw);
    const city = tidyCity(cityRaw);
    if (!st || !city || city.includes(',')) return -1;
    const key = `${city.toLowerCase()}|${st}`;
    let i = index.get(key);
    if (i === undefined) {
      const c = coordinates(city, st); // [lat, lon]
      if (!c || !project(c[1], c[0])) i = -1;
      else {
        i = list.length;
        list.push({ lon: round2(c[1]), lat: round2(c[0]), city, state: st, n: 0 });
      }
      index.set(key, i);
    }
    return i;
  };
  return {
    list,
    /** The city index for a place, or -1 when we can't put it on the map honestly. */
    of(cityRaw, stateRaw) {
      const k = `${cityRaw}|${stateRaw}`;
      let i = raw.get(k);
      if (i === undefined) raw.set(k, (i = resolve(cityRaw, stateRaw)));
      if (i >= 0) list[i].n++;
      return i;
    },
  };
}

// ---- The land texture: a dot grid of where people live (the same grid as /atlas/us.svg) ---------

let landCache = null;
/** A grid over the 1000 x 620 map box; a cell is land when a town in data/us-cities.json falls in or next to it. */
export function landGrid(step = 6) {
  if (landCache?.step === step) return landCache;
  let towns = {};
  try {
    towns = JSON.parse(readFileSync(fileURLToPath(new URL('../data/us-cities.json', import.meta.url)), 'utf8'));
  } catch {
    /* no table: an empty grid */
  }
  const cols = Math.ceil(US_BOX.w / step);
  const rows = Math.ceil(US_BOX.h / step);
  const hit = new Uint8Array(cols * rows);
  for (const st of Object.keys(towns))
    for (const ll of Object.values(towns[st])) {
      const p = Array.isArray(ll) ? project(ll[1], ll[0]) : null;
      if (!p) continue;
      const x = Math.floor(p[0] / step), y = Math.floor(p[1] / step);
      if (x >= 0 && y >= 0 && x < cols && y < rows) hit[y * cols + x] = 1;
    }
  // Close small gaps (deserts and mountains have few towns): a cell with enough land around it is land.
  const at = (g, x, y) => (x >= 0 && y >= 0 && x < cols && y < rows ? g[y * cols + x] : 0);
  let g = hit;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Uint8Array(g);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        if (g[y * cols + x]) continue;
        let n = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx || dy) n += at(g, x + dx, y + dy);
        if (n >= (pass ? 9 : 7)) next[y * cols + x] = 1;
      }
    g = next;
  }
  // Drop specks with no neighbours (stray towns in the sea of an inset box).
  const out = new Uint8Array(g);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (!g[y * cols + x]) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) n += at(g, x + dx, y + dy);
      if (!n) out[y * cols + x] = 0;
    }
  const bytes = new Uint8Array(Math.ceil((cols * rows) / 8));
  let count = 0;
  for (let i = 0; i < out.length; i++) if (out[i]) (bytes[i >> 3] |= 1 << (i & 7)), count++;
  landCache = { step, cols, rows, cells: out, count, bits: Buffer.from(bytes).toString('base64') };
  return landCache;
}

/** /atlas/us.svg: the dot-matrix US as <symbol id="land">. Rows of dots are dashed lines with round caps. */
export function usSvg(step = 8) {
  const { cols, rows, cells } = landGrid(step);
  const half = step / 2;
  let d = '';
  for (let y = 0; y < rows; y++) {
    let x = 0;
    while (x < cols) {
      if (!cells[y * cols + x]) {
        x++;
        continue;
      }
      let end = x;
      while (end + 1 < cols && cells[y * cols + end + 1]) end++;
      d += `M${x * step + half} ${y * step + half}h${(end - x) * step + 0.01}`;
      x = end + 1;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${US_BOX.w} ${US_BOX.h}">` +
    `<symbol id="land" viewBox="0 0 ${US_BOX.w} ${US_BOX.h}"><path fill="none" stroke="currentColor" stroke-width="${(step * 0.42).toFixed(2)}" stroke-linecap="round" stroke-dasharray="0 ${step}" d="${d}"/></symbol>` +
    `<use href="#land" color="#8F8A81"/></svg>`
  );
}

// ---- Board rows ---------------------------------------------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const httpUrl = (u) => {
  try {
    const x = new URL(String(u || ''));
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch {
    return '';
  }
};
const shortDate = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
};
const isoTime = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z') : '';
};

/** One server-rendered board row (section 6.5). Everything is escaped; no inline styles or scripts. */
export function boardRow(item) {
  const url = httpUrl(item.url);
  if (!url || !item.title) return '';
  const place = item.city && item.state ? `${item.city}, ${item.state}` : item.remote ? 'Remote' : item.state || '';
  const meta = [item.company, place].filter(Boolean).join(' · ');
  const when = item.postedAt || item.checkedAt || '';
  const dt = isoTime(when);
  return (
    `<li class="ds-row" data-kind="internship" data-id="${esc(item.id)}">` +
    `<a class="ds-row-link" href="${esc(url)}" target="_blank" rel="noopener">` +
    `<span class="ds-live" aria-hidden="true"></span>` +
    `<span class="ds-row-main"><strong class="ds-row-title">${esc(item.title)}</strong><span class="ds-row-meta">${esc(meta)}</span></span>` +
    (dt ? `<time class="ds-row-when ds-num" datetime="${esc(dt)}">${esc(shortDate(when))}</time>` : '') +
    `</a></li>`
  );
}

/** Put the rows where index.html has the marker. With no rows, the marker stays and the page fills it from JS. */
export function fillBoard(html, rows) {
  const s = String(html);
  return rows && s.includes(MARKER) ? s.replace(MARKER, rows) : s;
}

// ---- The payload --------------------------------------------------------------------------------

const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
const daysBetween = (fromIso, toIso) => Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / DAY);

export function buildAtlas(c, r, now) {
  const jobs = Array.isArray(c?.jobs) ? c.jobs : [];
  const programs = Array.isArray(r?.programs) ? r.programs : [];
  const labs = Array.isArray(r?.labs) ? r.labs : [];
  const today = dayOf(now);
  const places = makePlaces();
  const pts = []; // [city, kind, topic, fresh, soon, paid]
  const placed = { internships: 0, programs: 0, labs: 0 };
  const unplaced = { internships: 0, programs: 0, labs: 0, closed: 0 };
  let remote = 0;

  for (const j of jobs) {
    if (j?.remote) remote++;
    const posted = Date.parse(j?.postedAt);
    if (!j?.title || !httpUrl(j.url) || posted < now - MAX_AGE) {
      unplaced.internships++;
      continue;
    }
    let city = -1;
    for (const p of j.places || []) if ((city = places.of(p.city, p.state)) >= 0) break;
    if (city < 0) {
      unplaced.internships++;
      continue;
    }
    placed.internships++;
    pts.push([city, KIND.internship, internshipTopic(j.title), posted >= now - FRESH && posted <= now + HOUR, 0, 0]);
  }

  for (const p of programs) {
    if (p?.closed) {
      unplaced.closed++;
      continue;
    }
    const city = places.of(p?.city, p?.state);
    if (city < 0) {
      unplaced.programs++;
      continue;
    }
    placed.programs++;
    const left = p.deadline ? daysBetween(today, p.deadline) : Infinity;
    pts.push([city, KIND.program, researchTopic(p, { nih: p.source !== 'nsf-reu' }), 0, left >= 0 && left <= SOON_FLAG_DAYS, !!p.stipend]);
  }

  for (const l of labs) {
    const city = places.of(l?.city, l?.state);
    if (city < 0) {
      unplaced.labs++;
      continue;
    }
    placed.labs++;
    const awarded = Date.parse(`${l.awardDate || ''}T12:00:00Z`);
    pts.push([city, KIND.lab, researchTopic(l, { nih: l.source === 'nih' }), awarded >= now - FRESH, 0, 0]);
  }

  // Busiest cities first, so index 0 is the brightest; points grouped by city compress well.
  const order = places.list.map((p, i) => i).sort((a, b) => places.list[b].n - places.list[a].n || a - b);
  const remap = new Int32Array(order.length);
  order.forEach((old, i) => (remap[old] = i));
  const cities = order.map((i) => {
    const p = places.list[i];
    return [p.lon, p.lat, p.city, p.state];
  });
  const words = new Uint32Array(pts.length);
  pts
    .map((p) => [remap[p[0]], ...p.slice(1)])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
    .forEach(([ci, kind, topic, fresh, soon, paid], i) => {
      words[i] = ((ci & 0x3fff) | (kind << 14) | ((topic & 31) << 16) | (fresh ? 1 << 21 : 0) | (soon ? 1 << 22 : 0) | (paid ? 1 << 23 : 0)) >>> 0;
    });
  // Little-endian on every platform.
  const buf = Buffer.alloc(words.length * 4);
  words.forEach((w, i) => buf.writeUInt32LE(w, i * 4));

  // REU and pre-med deadlines in the next 45 days, soonest first.
  const soon = [];
  const seen = new Set();
  for (const p of programs) {
    if (!p?.deadline || p.closed) continue;
    const left = daysBetween(today, p.deadline);
    if (left < 0 || left > SOON_LIST_DAYS) continue;
    const t = cleanProgram(p.title);
    const h = cleanSchool(p.institution);
    const u = programPath(p) || httpUrl(p.site || p.url);
    const key = `${t}|${h}`.toLowerCase();
    if (!t || !u || seen.has(key)) continue;
    seen.add(key);
    soon.push({ d: p.deadline, t, h, c: left, u });
  }
  soon.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.t < b.t ? -1 : a.t > b.t ? 1 : 0));

  // The freshest postings an undergraduate could apply to (the same rules as the public lists).
  const fresh = [];
  const taken = new Set();
  const newest = jobs
    .filter((j) => j?.title && j.company && httpUrl(j.url) && undergradTitle(j.title) && !/\blegal\b/i.test(j.title))
    .map((j) => ({ j, t: Date.parse(j.postedAt) || 0 }))
    .filter(({ t }) => t <= now + HOUR && t >= now - MAX_AGE)
    .sort((a, b) => b.t - a.t);
  for (const { j } of newest) {
    const p = (j.places || []).find((x) => stateCode(x.state) && !String(x.city || '').includes(',')) || null;
    if (!p && !j.remote) continue;
    const key = `${j.title}|${j.company}`.toLowerCase();
    if (taken.has(key)) continue;
    taken.add(key);
    fresh.push({
      id: String(j.id || ''),
      title: String(j.title),
      company: String(j.company),
      city: p ? tidyCity(p.city) : '',
      state: p ? stateCode(p.state) : '',
      remote: !!j.remote,
      url: httpUrl(j.url),
      postedAt: j.postedAt || '',
      checkedAt: j.checkedAt || c?.generatedAt || '',
    });
    if (fresh.length >= 12) break;
  }

  const land = landGrid(6);
  const newer = [c?.generatedAt, r?.generatedAt].filter(Boolean).sort().pop() || '';
  return {
    data: {
      v: 1,
      generatedAt: newer,
      checked: { internships: c?.generatedAt || '', research: r?.generatedAt || '' },
      totals: {
        internships: jobs.length,
        programs: programs.length,
        labs: labs.length,
        remote,
        placed,
      },
      topics: TOPICS,
      cities,
      points: buf.toString('base64'),
      soon: soon.slice(0, 40),
      fresh,
      land: { step: land.step, cols: land.cols, rows: land.rows, bits: land.bits },
    },
    unplaced,
  };
}

/**
 * @param {{ catalog, research, clock }} deps the in-memory catalogs (lib/internships.mjs, lib/research.mjs)
 */
export function createAtlas({ catalog, research, clock = () => Date.now() } = {}) {
  let built = { key: '', value: null, pending: null };
  let board = { at: -Infinity, n: 0, html: '', key: '' };

  async function current() {
    const [c, r] = await Promise.all([catalog?.all?.(), research?.all?.()].map((p) => Promise.resolve(p).catch(() => null)));
    const now = clock();
    const key = `${c?.generatedAt || ''}|${r?.generatedAt || ''}|${c?.jobs?.length || 0}|${r?.programs?.length || 0}|${Math.floor(now / HOUR)}`;
    if (built.key === key && built.value) return built.value;
    const { data, unplaced } = buildAtlas(c, r, now);
    const body = JSON.stringify(data);
    const value = {
      body,
      gzip: gzipSync(body, { level: 9 }),
      etag: `"a1-${createHash('sha1').update(body).digest('base64url').slice(0, 22)}"`,
      data,
      unplaced,
    };
    built = { key, value };
    return value;
  }

  let svg = null;
  return {
    /** The /api/atlas body and its ETag (plus a gzipped copy and the counts that couldn't be placed). */
    payload: () => current(),
    /** Up to n board rows from the freshest internships, as HTML. Cached for 5 minutes. */
    async boardRows(n = 6) {
      const now = clock();
      const { data, etag } = await current();
      if (board.n === n && board.key === etag && now - board.at < 5 * 60_000) return board.html;
      const html = data.fresh.slice(0, Math.max(0, Math.min(n, 12))).map(boardRow).join('');
      board = { at: now, n, html, key: etag };
      return html;
    },
    usSvg: () => (svg ??= usSvg()),
  };
}

/** Answer a GET for /api/atlas or /atlas/us.svg; returns false when the path isn't one of ours. */
export async function handleAtlas(req, res, url, { atlas, headers = {} }) {
  if (url.pathname !== '/api/atlas' && url.pathname !== '/atlas/us.svg') return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  const matches = (etag) =>
    String(req.headers['if-none-match'] || '')
      .split(',')
      .some((t) => t.trim().replace(/^W\//, '') === etag);
  if (url.pathname === '/atlas/us.svg') {
    const body = atlas.usSvg();
    const etag = `"u1-${createHash('sha1').update(body).digest('base64url').slice(0, 16)}"`;
    const base = { ...headers, 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400', ETag: etag, Vary: 'Accept-Encoding' };
    if (matches(etag)) return res.writeHead(304, base), res.end(), true;
    const bytes = gz ? gzipSync(body) : Buffer.from(body);
    res.writeHead(200, { ...base, ...(gz ? { 'Content-Encoding': 'gzip' } : {}), 'Content-Length': bytes.length });
    res.end(req.method === 'HEAD' ? undefined : bytes);
    return true;
  }
  let p;
  try {
    p = await atlas.payload();
  } catch (e) {
    console.error('atlas failed:', e?.message);
    res.writeHead(503, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'The map is not ready yet.' }));
    return true;
  }
  const base = { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600', ETag: p.etag, Vary: 'Accept-Encoding' };
  if (matches(p.etag)) return res.writeHead(304, base), res.end(), true;
  const bytes = gz ? p.gzip : Buffer.from(p.body);
  res.writeHead(200, { ...base, ...(gz ? { 'Content-Encoding': 'gzip' } : {}), 'Content-Length': bytes.length });
  res.end(req.method === 'HEAD' ? undefined : bytes);
  return true;
}
