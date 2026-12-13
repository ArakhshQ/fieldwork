// Professional profiles for the people Connect finds: LinkedIn first, so a student can reach someone
// whose email isn't public. Three sources, most certain first:
//  1. ORCID: links the researcher added to their own record.
//  2. Their own university page: links printed on it that carry their name.
//  3. A web search of LinkedIn (Tavily): only when the name AND the institution match, and only one
//     profile does. Many people share a name, so a doubtful match is dropped, never shown.
// Work profiles only. We don't look for Facebook, Instagram or other personal accounts.
import { findPlace } from './locations.mjs';

const UA = 'InterniumConnect/1.0 (+https://internium.app)';
const plain = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const letters = (s) => plain(s).replace(/[^a-z]/g, '');
const nameParts = (name) =>
  plain(name)
    .replace(/,.*$/, '')
    .replace(/\b(dr|prof|professor|jr|sr|ii|iii|iv|phd|md)\b\.?/g, ' ')
    .split(/[^a-z'-]+/)
    .filter(Boolean);

/** The kind of profile a link is, with a tidy address, or null when it isn't one we show. */
export function readProfile(url) {
  let u;
  try {
    u = new URL(String(url).trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  const [a = '', b = ''] = u.pathname.split('/').filter(Boolean);
  if (/(^|\.)linkedin\.com$/.test(host)) return a === 'in' && /^[^\s/<>"']{2,120}$/.test(b) ? { kind: 'linkedin', url: `https://www.linkedin.com/in/${b}`, handle: b } : null;
  if (host === 'scholar.google.com') {
    const user = u.searchParams.get('user') || '';
    return /^[\w-]{6,20}$/.test(user) ? { kind: 'scholar', url: `https://scholar.google.com/citations?user=${user}`, handle: '' } : null;
  }
  if (host === 'twitter.com' || host === 'x.com')
    return /^@?\w{2,15}$/.test(a) && !b && !/^(home|share|intent|search|i|hashtag)$/i.test(a) ? { kind: 'x', url: `https://x.com/${a.replace('@', '')}`, handle: a } : null;
  if (host === 'bsky.app') return a === 'profile' && /^[\w.:-]{3,80}$/.test(b) ? { kind: 'bluesky', url: `https://bsky.app/profile/${b}`, handle: b } : null;
  if (host === 'github.com') return /^[\w-]{1,39}$/.test(a) && !b ? { kind: 'github', url: `https://github.com/${a}`, handle: a } : null;
  if (host === 'researchgate.net') return a === 'profile' && /^[\w.-]{3,100}$/.test(b) ? { kind: 'researchgate', url: `https://www.researchgate.net/profile/${b}`, handle: b } : null;
  return null;
}

/** Links the researcher put on their own ORCID record. */
export async function fromOrcid(orcid, { fetchImpl }) {
  const id = String(orcid || '').match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/)?.[0];
  if (!id) return [];
  try {
    const res = await fetchImpl(`https://pub.orcid.org/v3.0/${id}/researcher-urls`, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return [];
    const d = await res.json();
    return (d['researcher-url'] || []).map((x) => readProfile(x?.url?.value)).filter(Boolean).map((p) => ({ ...p, from: 'orcid' }));
  } catch {
    return [];
  }
}

/** Links on their own page. A page also links to the school's accounts and colleagues, so the handle must carry their last name. */
export function fromPage(text, name) {
  const last = letters(nameParts(name).at(-1));
  if (last.length < 3) return [];
  const found = [...String(text || '').matchAll(/https?:\/\/[^\s<>"')\]]+/g)].map((m) => readProfile(m[0].replace(/[.,;]+$/, ''))).filter(Boolean);
  const scholars = new Set(found.filter((p) => p.kind === 'scholar').map((p) => p.url));
  return found.filter((p) => (p.kind === 'scholar' ? scholars.size === 1 : letters(decode(p.handle)).includes(last))).map((p) => ({ ...p, from: 'page' }));
}
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

const GENERIC = new Set('the of at and for in university college school institute institution medical medicine center centre hospital health state research system campus technology sciences science national'.split(' '));
const ACADEMIC = /\b(professor|prof|faculty|researcher|research|scientist|lab|laboratory|postdoc\w*|lecturer|ph\.?d|investigator|neuroscientist|biologist|physician)\b/i;

/**
 * Is this institution named in the text? The full name counts, and so does a capital-letter short form
 * (MIT, UCLA). A single telling word ("Dartmouth") counts next to an academic one, unless it's
 * also a place: "Boston" on a profile says where someone lives, not that they work at Boston University.
 */
export function atInstitution(text, institution) {
  const t = plain(text).replace(/[^a-z0-9]+/g, ' ');
  const full = plain(institution).replace(/^the /, '').replace(/[^a-z0-9]+/g, ' ').trim();
  if (full && t.includes(full)) return true;
  const short = (String(institution).match(/\b[A-Z]/g) || []).join('');
  if (short.length >= 3 && new RegExp(`\\b${short}\\b`).test(String(text))) return true;
  const telling = full.split(' ').filter((w) => w.length > 3 && !GENERIC.has(w));
  if (!telling.length || findPlace(telling.join(' ')).state) return false;
  return telling.every((w) => t.split(' ').includes(w)) && ACADEMIC.test(String(text));
}

/** Their LinkedIn among search results, when exactly one profile has both their name and their institution. */
export function pickLinkedIn(results, { name, institution }) {
  const parts = nameParts(name);
  const first = parts[0] || '';
  const last = parts.at(-1) || '';
  if (first.length < 2 || last.length < 2 || parts.length < 2) return null;
  const hits = new Map();
  for (const r of results || []) {
    const p = readProfile(r?.url);
    if (p?.kind !== 'linkedin') continue;
    const title = String(r.title || '').replace(/\|\s*LinkedIn.*$/i, '');
    const [who, ...rest] = title.split(/\s+[-–—|]\s+/);
    const said = nameParts(who);
    if (said[0] !== first || !said.includes(last)) continue;
    if (atInstitution(rest.join(' '), institution)) hits.set(p.url, { ...p, strong: true });
    else if (ACADEMIC.test(`${r.content || ''}`) && atInstitution(r.content, institution) && !hits.has(p.url)) hits.set(p.url, { ...p, strong: false });
  }
  const all = [...hits.values()];
  const strong = all.filter((p) => p.strong);
  const best = strong.length ? strong : all;
  return best.length === 1 ? { kind: 'linkedin', url: best[0].url, from: 'search' } : null;
}

export async function searchLinkedIn(person, { fetchImpl, tavilyKey }) {
  if (!tavilyKey) return null;
  try {
    const res = await fetchImpl('https://api.tavily.com/search', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tavilyKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: `${person.name} ${person.institution} LinkedIn`, max_results: 8, include_domains: ['linkedin.com'] }),
      signal: AbortSignal.timeout(20000),
    });
    return res.ok ? pickLinkedIn((await res.json()).results, person) : null;
  } catch {
    return null;
  }
}

const ORDER = ['linkedin', 'scholar', 'x', 'bluesky', 'github', 'researchgate'];
/**
 * @param {{ name: string, institution: string, orcid?: string }} person
 * @param {{ pageText?: string }} o the text of their own page, when we found one
 * @returns {Promise<{kind: string, url: string, from: 'orcid'|'page'|'search'}[]>} one per kind, LinkedIn first
 */
export async function findProfiles(person, { pageText = '', fetchImpl, tavilyKey = '' }) {
  const out = new Map();
  for (const p of [...(await fromOrcid(person.orcid, { fetchImpl })), ...fromPage(pageText, person.name)]) if (!out.has(p.kind)) out.set(p.kind, { kind: p.kind, url: p.url, from: p.from });
  if (!out.has('linkedin')) {
    const p = await searchLinkedIn(person, { fetchImpl, tavilyKey });
    if (p) out.set('linkedin', p);
  }
  return ORDER.filter((k) => out.has(k)).map((k) => out.get(k));
}

/** LinkedIn's own people search, already filled in, for when we couldn't be sure. */
export const linkedInSearch = (person) => `https://www.linkedin.com/search/results/people/?${new URLSearchParams({ keywords: `${person.name} ${person.institution}` })}`;
