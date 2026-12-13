// One lookup for a person we show (Connect, or the professor behind a lab or program):
// their own page, their photo from it, their email and their LinkedIn.
//   GET /api/person?name=&org=&page=&orcid=&deep=1   → { page, photo, email, linkedin }
//   GET /api/photo/image?u=&s=                        → the photo, passed through (signed, never stored)
// The basic lookup (for the result list) finds their page with one web search, then reads it for free:
// photo, email and LinkedIn links on it, plus the free NSF and ORCID records. deep=1 (when a student
// opens the details) adds a directory search for the email and a LinkedIn search, only for what's
// still missing. Answers are remembered for 30 days, so the same professor never costs twice.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { publicHttps } from './applylinks.mjs';
import { atInstitution, fromPage, searchLinkedIn } from './profiles.mjs';
import { nameKey, hasName, textOf, plain, safeGet, pickPhoto, fullSize, imageSize, looksLikePortrait, siteName, OFFICIAL_HOST, PAGE_BYTES, IMAGE_BYTES, IMAGE_TYPES } from './photos.mjs';
import { emailOnPage, nsfEmail, orcidEmail, searchEmail, sameOrg } from './contacts.mjs';

const DAY = 86400000;

export function createPeople({ env = {}, fetchImpl = fetch, lookup, clock = () => Date.now() } = {}) {
  const key = env.PHOTO_SIGNING_KEY || randomBytes(32).toString('hex');
  const sign = (u) => createHmac('sha256', key).update(u).digest('base64url').slice(0, 22);
  const optOut = new Set(String(env.PHOTO_OPT_OUT || '').split(/[,;\n]/).map((n) => nameKey(n)).filter((k) => k.last).map((k) => `${k.first} ${k.last}`));
  // Each web search costs $0.008. Page searches: at most about $24 a month; deep lookups use up to
  // two searches each: at most about $19 a month.
  const pageSearchesPerDay = Number(env.PEOPLE_SEARCHES_PER_DAY) || 100;
  const deepPerDay = Number(env.PEOPLE_DEEP_PER_DAY) || 40;
  const tavilyKey = env.TAVILY_API_KEY || '';
  const net = lookup ? { lookup } : {};
  const cache = new Map(); // name|org|page -> { at, value, deep }
  const rates = new Map(); // ip -> per-day counts
  const totals = { day: '', pages: 0, deep: 0 };

  async function readPage(page, name, org) {
    const u = publicHttps(page);
    if (!u || !OFFICIAL_HOST.test(u.hostname)) return null;
    const got = await safeGet(u.href, { fetchImpl, ...net, accept: 'text/html,application/xhtml+xml', maxBytes: PAGE_BYTES });
    if (!got || (got.type && !/html|xml/.test(got.type))) return null;
    const html = got.body.toString('utf8');
    const text = textOf(html);
    if (!hasName(text, nameKey(name))) return null;
    const atOrg = !org || atInstitution(`${text} ${u.hostname.replace(/\./g, ' ')}`, org) || atInstitution(text, org) || sameOrg(org, text.slice(0, 4000));
    return { html, url: got.url, atOrg };
  }

  async function checkImage(src, how) {
    const got = await safeGet(src, { fetchImpl, ...net, accept: 'image/avif,image/webp,image/jpeg,image/png,image/*', maxBytes: IMAGE_BYTES });
    if (!got || !IMAGE_TYPES.test(got.type)) return null;
    const size = imageSize(got.body);
    if (size ? !looksLikePortrait(size) : how !== 'alt') return null;
    return size || {};
  }

  /** The labelled photo on their page that's a sharp portrait, in the biggest copy the site has. */
  async function photoFrom(read, name) {
    const pick = pickPhoto(read.html, read.url, name);
    if (!pick) return null;
    let size = null;
    let tries = 0;
    for (const src of pick.candidates) {
      for (const each of [src, ...fullSize(src)]) {
        if (++tries > 5) break;
        const s = await checkImage(each, pick.how);
        if (s && (!size || (s.width || 0) > (size.width || 0))) (size = s), (pick.src = each);
      }
      if (size || tries > 5) break;
    }
    return size ? { src: `/api/photo/image?u=${encodeURIComponent(pick.src)}&s=${sign(pick.src)}`, from: read.url, host: siteName(read.url), how: pick.how, ...size } : null;
  }

  /** Their own page, from a web search: only an official site that names them in full. */
  async function searchPage(name, org) {
    if (!tavilyKey || !org) return [];
    try {
      const res = await fetchImpl('https://api.tavily.com/search', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tavilyKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: `"${name}" ${org}`, max_results: 5 }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) return [];
      const who = nameKey(name);
      return ((await res.json()).results || [])
        .filter((r) => {
          const u = publicHttps(r.url);
          return u && OFFICIAL_HOST.test(u.hostname) && hasName(`${r.title} ${r.content}`, who);
        })
        .map((r) => r.url)
        .slice(0, 2);
    } catch {
      return [];
    }
  }

  const asEmail = (e) => (e ? { address: e.email, from: e.from || '', source: e.source } : null);

  /** The free part: their page (searched once if we don't have it), then what's on it, NSF and ORCID. */
  async function basic({ name, org, page, orcid }, { mayPageSearch }) {
    const out = { page: '', photo: null, email: null, linkedin: '' };
    const pages = page ? [page] : mayPageSearch ? await searchPage(name, org) : [];
    for (const p of pages) {
      const read = await readPage(p, name, page ? '' : org).catch(() => null);
      if (!read?.atOrg) continue;
      out.page = read.url;
      const who = nameKey(name);
      if (!optOut.has(`${who.first} ${who.last}`)) out.photo = await photoFrom(read, name).catch(() => null);
      out.email = asEmail(emailOnPage(read.html, read.url, name));
      out.linkedin = fromPage(read.html, name).find((x) => x.kind === 'linkedin')?.url || '';
      break;
    }
    if (!out.email) out.email = asEmail((await nsfEmail(name, org, { fetchImpl })) || (await orcidEmail(orcid, name, { fetchImpl })));
    return out;
  }

  /** The paid part, only for what's still missing: a directory search for the email, and LinkedIn. */
  async function deepen(out, { name, org }) {
    const [email, li] = await Promise.all([
      out.email ? null : searchEmail(name, org, { fetchImpl, tavilyKey }),
      out.linkedin ? null : searchLinkedIn({ name, institution: org }, { fetchImpl, tavilyKey }),
    ]);
    return { ...out, email: out.email || asEmail(email), linkedin: out.linkedin || li?.url || '' };
  }

  function counts(ip) {
    const today = new Date(clock()).toISOString().slice(0, 10);
    if (totals.day !== today) Object.assign(totals, { day: today, pages: 0, deep: 0 });
    let r = rates.get(ip);
    if (!r || r.day !== today) rates.set(ip, (r = { day: today, lookups: 0, pages: 0, deep: 0, images: 0 }));
    if (rates.size > 20000) for (const [k, v] of rates) if (v.day !== today) rates.delete(k);
    return r;
  }

  /** For Connect and tests: the whole lookup, without the per-visitor limits. */
  async function find(person, { deep = false } = {}) {
    const out = await basic(person, { mayPageSearch: true });
    return deep ? deepen(out, person) : out;
  }

  async function handle(req, res, url, { send, headers }) {
    const ip = req.socket.remoteAddress || 'unknown';
    if (req.method !== 'GET') return send(405, { error: 'Use GET.' });
    if (url.pathname === '/api/photo/image') {
      const u = String(url.searchParams.get('u') || '');
      const s = Buffer.from(String(url.searchParams.get('s') || ''));
      const want = Buffer.from(sign(u));
      if (s.length !== want.length || !timingSafeEqual(s, want)) return send(404, { error: 'No such photo.' });
      if (++counts(ip).images > 600) return send(429, { error: 'Too many photos today.' });
      const got = await safeGet(u, { fetchImpl, ...net, accept: 'image/avif,image/webp,image/jpeg,image/png,image/*', maxBytes: IMAGE_BYTES });
      if (!got || !IMAGE_TYPES.test(got.type)) return send(404, { error: 'The photo is no longer there.' });
      res.writeHead(200, {
        ...headers,
        'Content-Type': got.type,
        'Content-Length': got.body.length,
        'Cache-Control': 'private, max-age=604800',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Content-Disposition': 'inline',
      });
      return res.end(got.body);
    }
    const param = (k, n) => String(url.searchParams.get(k) || '').replace(/[\x00-\x1f<>"]/g, ' ').trim().slice(0, n);
    const person = { name: param('name', 120), org: param('org', 200), page: param('page', 1000), orcid: param('orcid', 40) };
    const deep = url.searchParams.get('deep') === '1';
    if (nameKey(person.name).last.length < 2) return send(400, { error: 'Send a full name.' });
    const cacheKey = `${plain(person.name)}|${plain(person.org)}|${person.page}`;
    const hit = cache.get(cacheKey);
    const fresh = hit && clock() - hit.at < 30 * DAY;
    if (fresh && (hit.deep || !deep)) return send(200, hit.value);
    const r = counts(ip);
    if (++r.lookups > 300) return send(429, { error: 'Too many lookups today.' });
    let value = fresh ? hit.value : null;
    let complete = true; // false when today's search limit stopped us: don't remember that answer
    if (!value) {
      const mayPageSearch = !person.page && !!tavilyKey && r.pages < 40 && totals.pages < pageSearchesPerDay;
      if (mayPageSearch) r.pages++, totals.pages++;
      complete = !!person.page || mayPageSearch || !tavilyKey;
      value = await basic(person, { mayPageSearch }).catch(() => ({ page: '', photo: null, email: null, linkedin: '' }));
    }
    let didDeep = false;
    if (deep && tavilyKey && (!value.email || !value.linkedin) && r.deep < 20 && totals.deep < deepPerDay) {
      r.deep++, totals.deep++;
      value = await deepen(value, person).catch(() => value);
      didDeep = true;
    }
    if (complete) cache.set(cacheKey, { at: fresh ? hit.at : clock(), value, deep: didDeep || (fresh && hit.deep) || (deep && !!value.email && !!value.linkedin) });
    if (cache.size > 8000) cache.delete(cache.keys().next().value);
    return send(200, value);
  }

  return { handle, find, sign };
}
