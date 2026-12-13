// Emails for the people Internium shows (Connect, and the professors behind labs and programs).
// We look in several places and stop at the first certain answer:
//  1. Their own page at their university (the most current): plain addresses, mailto links,
//     "jane [at] school [dot] edu", and Cloudflare-protected addresses.
//  2. The NSF grant record, which lists the investigator's email (free, official), at the same institution.
//  3. Their public ORCID record, when they made the email public.
//  4. A web search (Tavily) of directory, department and lab pages at their institution.
// Lab and program cards from NSF already carry the grant's email in the research data.
// An address is never guessed or built from a pattern, and it must belong to this person: their name
// is in it, or it sits next to their name on a page about them. When nothing passes, we show nothing.
import { nameKey, hasName, textOf, plain, safeGet, OFFICIAL_HOST } from './photos.mjs';
import { publicHttps } from './applylinks.mjs';

const UA = 'InterniumContacts/1.0 (+https://internium.app/privacy)';
const WORK_MAIL = /\.(edu|org|gov|us)$|\.(ac|edu)\.[a-z]{2}$/;
const SHARED =
  /^(info|admin|administrator|contact|webmaster|web|help|support|noreply|no-reply|donotreply|office|dept|department|reception|frontdesk|grad|graduate|undergrad|admissions|chair|dean|hr|jobs|careers|news|media|press|communications|events|alumni|library|it|helpdesk|security|privacy|abuse|postmaster|registrar|advising|program|programs|lab|labs|team|hello|general|inquiries|enquiries|reu|summer)([._-]|\d|$)/;
// Role words anywhere in an address that isn't name-shaped.
const ROLE = /chair|office|admin|info|dept|staff|assist|coord|program|center|centre|desk|contact|support|help|webm|news|event|admiss|advis|grad|undergrad|reu|summer|lab|manager|director|dean|secretar|business|finance|hr/;
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+/g;
const GENERIC_ORG = new Set('the of at and for in university college school institute institution medical medicine center centre hospital health state research system campus technology sciences science national foundation inc main'.split(' '));

/** Readable addresses out of the ways pages hide them. */
export function revealEmails(html) {
  return String(html || '')
    .replace(/data-cfemail="([0-9a-f]+)"/gi, (_, hex) => {
      // Cloudflare's protection: the first byte is a key XORed with each following byte.
      const key = Number.parseInt(hex.slice(0, 2), 16);
      let out = '';
      for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16) ^ key);
      return `> ${out} <`;
    })
    .replace(/<a\b[^>]*href\s*=\s*["']mailto:([^"'?>]+)[^>]*>/gi, (_, a) => ` ${decodeURIComponent(a)} `)
    .replace(/&#0*64;|&#x0*40;/gi, '@')
    .replace(/&#0*46;|&#x0*2e;/gi, '.');
}
const unhide = (text) =>
  String(text || '')
    .replace(/\s*[[({<]\s*(at|AT)\s*[\])}>]\s*/g, '@')
    .replace(/\s*[[({<]\s*(dot|DOT)\s*[\])}>]\s*/g, '.')
    .replace(/(\w)\s+(?:at|AT)\s+([\w-]+(?:\s+(?:dot|DOT)\s+[\w-]+)+)\b/g, (m, a, rest) => (/\b(dot|DOT)\b/.test(rest) ? `${a}@${rest.replace(/\s+(?:dot|DOT)\s+/g, '.')}` : m));

/** Is this person's name in the address? jane.smith@, jsmith@, smithj@, jane@, js-smith@ … */
export function nameInEmail(local, name) {
  const who = typeof name === 'string' ? nameKey(name) : name;
  const l = plain(local).replace(/[^a-z]/g, '');
  const f = who.first.replace(/[^a-z]/g, '');
  const s = who.last.replace(/[^a-z]/g, '');
  if (!f || !s) return false;
  if (s.length >= 3 && l.includes(s)) return true;
  return [f + s, f[0] + s, s + f, s + f[0], f + s[0], ...(f.length >= 3 ? [f] : [])].includes(l);
}

/** Two institution names that are the same place: "Purdue University" and "Purdue University West Lafayette". */
export function sameOrg(a, b) {
  const words = (s) => new Set(plain(s).split(/[^a-z]+/).filter((w) => w.length > 2 && !GENERIC_ORG.has(w)));
  const [x, y] = [words(a), words(b)].sort((p, q) => p.size - q.size);
  if (!x.size) return false;
  return [...x].every((w) => y.has(w));
}

/**
 * This person's addresses in a page's text, best first. A name-shaped address counts anywhere. On a page
 * about them (their full name is its title), a work address within a short distance of their name counts,
 * and so does the only personal work address on the page.
 */
export function emailsIn(text, name, { aboutThem = false } = {}) {
  const who = nameKey(name);
  if (!who.first || who.last.length < 2) return [];
  const t = unhide(text);
  const low = plain(t);
  const near = [];
  for (const m of low.matchAll(new RegExp(`\\b${who.last.replace(/[^a-z'-]/g, '')}\\b`, 'g'))) near.push(m.index);
  const found = new Map();
  for (const m of t.matchAll(EMAIL)) {
    const email = m[0].replace(/[.,;:]+$/, '').toLowerCase();
    const [local, domain] = email.split('@');
    if (!WORK_MAIL.test(domain) || SHARED.test(local) || found.has(email)) continue;
    const named = nameInEmail(local, who);
    if (!named && ROLE.test(local)) continue; // "mcbchair@", "bioeoffice@": a role, not the person
    const close = aboutThem && near.some((i) => Math.abs(i - m.index) < 260);
    found.set(email, { email, score: named ? 3 : close ? 2 : 0 });
  }
  const all = [...found.values()];
  if (aboutThem && !all.some((e) => e.score) && all.length === 1) all[0].score = 1;
  return all.filter((e) => e.score).sort((a, b) => b.score - a.score);
}

/** The email on their most recent NSF grant at this institution (NSF lists it publicly). */
export async function nsfEmail(name, org, { fetchImpl }) {
  const who = nameKey(name);
  if (!who.first || who.last.length < 2) return null;
  try {
    const q = new URLSearchParams({ pdPIName: `${who.first} ${who.last}`, printFields: 'id,piFirstName,piLastName,piEmail,awardeeName,date', rpp: '25' });
    const res = await fetchImpl(`https://api.nsf.gov/services/v1/awards.json?${q}`, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) return null;
    const awards = (await res.json())?.response?.award || [];
    const when = (d) => {
      const [m, day, y] = String(d || '').split('/');
      return `${y}-${m}-${day}`;
    };
    const mine = awards
      .filter((a) => {
        const k = nameKey(`${a.piFirstName || ''} ${a.piLastName || ''}`);
        const email = String(a.piEmail || '').toLowerCase();
        return k.first === who.first && k.last === who.last && /@/.test(email) && WORK_MAIL.test(email.split('@')[1]) && (!org || sameOrg(a.awardeeName, org));
      })
      .sort((a, b) => when(b.date).localeCompare(when(a.date)));
    return mine[0] ? { email: mine[0].piEmail.toLowerCase(), from: `https://www.nsf.gov/awardsearch/showAward?AWD_ID=${encodeURIComponent(mine[0].id)}`, source: 'grant' } : null;
  } catch {
    return null;
  }
}

/** The email they made public on their ORCID record. */
export async function orcidEmail(orcid, name, { fetchImpl }) {
  const id = String(orcid || '').match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/)?.[0];
  if (!id) return null;
  try {
    const res = await fetchImpl(`https://pub.orcid.org/v3.0/${id}/email`, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const list = ((await res.json())?.email || []).map((e) => String(e?.email || '').toLowerCase()).filter((e) => /@/.test(e) && WORK_MAIL.test(e.split('@')[1]));
    return list[0] ? { email: list[0], from: `https://orcid.org/${id}`, source: 'orcid' } : null;
  } catch {
    return null;
  }
}

/** The best email on one page we fetched (their own page, a directory, a lab site). */
export function emailOnPage(html, url, name) {
  const who = nameKey(name);
  const title = textOf((String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') + ' | ' + textOf((String(html).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '');
  const text = textOf(revealEmails(html));
  if (!hasName(text, who)) return null;
  const best = emailsIn(text, name, { aboutThem: hasName(title, who) })[0];
  return best ? { email: best.email, from: url, source: 'page' } : null;
}

/** Directory, department and lab pages at their institution that list them, from a web search. */
export async function searchEmail(name, org, { fetchImpl, tavilyKey }) {
  if (!tavilyKey || !org) return null;
  const who = nameKey(name);
  try {
    const res = await fetchImpl('https://api.tavily.com/search', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tavilyKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: `"${name}" ${org} email`, max_results: 6, include_raw_content: true }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return null;
    for (const r of (await res.json()).results || []) {
      const u = publicHttps(r.url);
      const text = String(r.raw_content || r.content || '');
      if (!u || !OFFICIAL_HOST.test(u.hostname) || !hasName(text, who)) continue;
      if (!sameOrg(`${text.slice(0, 20000)} ${u.hostname.replace(/\./g, ' ')}`, org) && !plain(text).includes(plain(org))) continue;
      const best = emailsIn(text, name, { aboutThem: hasName(r.title, who) })[0];
      if (best) return { email: best.email, from: u.href, source: 'directory' };
    }
  } catch {
    /* no email from the web */
  }
  return null;
}

/**
 * Their email, trying each source in turn. `page`/`html` is their own page when we already have it.
 * `deep` adds the paid web search; the free sources always run.
 */
export async function findEmail({ name, org = '', page = '', html = '', orcid = '' }, { fetchImpl = fetch, lookup, tavilyKey = '', deep = false } = {}) {
  if (!html && page && publicHttps(page) && OFFICIAL_HOST.test(publicHttps(page).hostname)) {
    const got = await safeGet(page, { fetchImpl, ...(lookup ? { lookup } : {}), accept: 'text/html,application/xhtml+xml', maxBytes: 1_500_000 });
    if (got && (!got.type || /html|xml/.test(got.type))) html = got.body.toString('utf8');
  }
  const onPage = html ? emailOnPage(html, page, name) : null;
  if (onPage) return onPage;
  const [grant, own] = await Promise.all([nsfEmail(name, org, { fetchImpl }), orcidEmail(orcid, name, { fetchImpl })]);
  if (grant || own) return grant || own;
  return deep ? searchEmail(name, org, { fetchImpl, tavilyKey }) : null;
}
