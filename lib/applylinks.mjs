// Find how to apply on a listing page: the application form link and any email address.
// No AI: we fetch the page's HTML (https only, public hosts only, small and quick) and read
// its links. Used by the free "look for the link and email" button and after an AI read.

const ATS_HOSTS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|workday\.com|icims\.com|smartrecruiters\.com|jobvite\.com|taleo\.net|bamboohr\.com|applytojob\.com|recruitee\.com|workable\.com|breezy\.hr|jazzhr\.com|paylocity\.com|ultipro\.com|successfactors\.com|oraclecloud\.com|handshake\.com|joinhandshake\.com)$/i;
const APPLY_WORDS = /\b(apply|application|submit|start (your|an) application|i'?m interested)\b/i;
const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+/g;
const SKIP_EMAIL = /^(no-?reply|donotreply|privacy|abuse|webmaster|postmaster|press|media|security|unsubscribe)@/i;
const GOOD_EMAIL = /^(careers?|jobs?|recruit|recruiting|hr|talent|intern|internships?|apply|hiring|employment|people|research)/i;
const MAX_BYTES = 1_500_000;
import { lookup as dnsLookup } from 'node:dns/promises';

/** True for loopback, private, link-local and other non-public addresses. */
export function privateAddress(ip) {
  let v = String(ip).toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) v = mapped[1];
  if (v.includes(':')) return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith('::ffff:') || v.startsWith('64:ff9b');
  const [a, b] = v.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Only public https hosts: no IPs, no localhost, no internal names. */
export function publicHttps(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return null;
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|example|invalid)$/.test(h)) return null;
  if (u.port && u.port !== '443') return null;
  return u;
}

async function getHtml(url, fetchImpl, lookup) {
  let current = publicHttps(url);
  for (let hop = 0; current && hop < 4; hop++) {
    // Check where the name points, so a public-looking name can't reach a private address.
    const addrs = await lookup(current.hostname, { all: true }).catch(() => []);
    if (!addrs.length || addrs.some((x) => privateAddress(x.address))) return null;
    const res = await fetchImpl(current.href, {
      redirect: 'manual',
      headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'FieldworkBot/1.0 (+student application helper)' },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers?.get?.('location');
      current = next ? publicHttps(new URL(next, current).href) : null;
      continue;
    }
    if (!res.ok) return null;
    const type = String(res.headers?.get?.('content-type') || '');
    if (type && !/html|xml|text\/plain/i.test(type)) return null;
    if (!res.body?.getReader) {
      const text = await res.text().catch(() => '');
      return { html: text.slice(0, MAX_BYTES), url: current.href };
    }
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      if (size > MAX_BYTES) {
        reader.cancel().catch(() => {});
        break;
      }
    }
    return { html: new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c)))).slice(0, MAX_BYTES), url: current.href };
  }
  return null;
}

const decode = (s) =>
  String(s)
    .replace(/&amp;/g, '&')
    .replace(/&#x2F;/gi, '/')
    .replace(/&#64;|&#x40;/gi, '@')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
const textOf = (html) => decode(String(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Read the links and emails out of a page's HTML. */
export function readApplyLinks(html, pageUrl) {
  const base = publicHttps(pageUrl);
  const links = new Map();
  const emails = new Set();
  const anchor = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  let n = 0;
  while ((m = anchor.exec(html)) && n++ < 3000) {
    const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1]);
    const raw = decode(href ? href[2] ?? href[3] ?? href[4] ?? '' : '').trim();
    const label = textOf(m[2]).slice(0, 80) || textOf(/\baria-label\s*=\s*"([^"]*)"/i.exec(m[1])?.[1] || '').slice(0, 80);
    if (/^mailto:/i.test(raw)) {
      const addr = decodeURIComponent(raw.slice(7).split('?')[0]).trim();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) emails.add(addr.toLowerCase());
      continue;
    }
    if (!base || !raw || raw.startsWith('#') || /^javascript:/i.test(raw)) continue;
    let u;
    try {
      u = publicHttps(new URL(raw, base).href);
    } catch {
      continue;
    }
    if (!u) continue;
    u.hash = '';
    const ats = ATS_HOSTS.test(u.hostname);
    const words = APPLY_WORDS.test(label) || /\/(apply|application)\b/i.test(u.pathname);
    if (!ats && !words) continue;
    const score = (ats ? 2 : 0) + (APPLY_WORDS.test(label) ? 2 : 0) + (/\/(apply|application)\b/i.test(u.pathname) ? 1 : 0);
    const prev = links.get(u.href);
    if (!prev || prev.score < score) links.set(u.href, { url: u.href, label: label || 'Application', score });
  }
  for (const e of textOf(html).match(EMAIL_RE) || []) emails.add(e.toLowerCase());
  const pageIsForm = base && ATS_HOSTS.test(base.hostname);
  const linkList = [...links.values()].sort((a, b) => b.score - a.score).slice(0, 3).map(({ url, label }) => ({ url, label }));
  if (pageIsForm && !linkList.some((l) => l.url === base.href)) linkList.unshift({ url: base.href, label: 'This page is the application' });
  const emailList = [...emails]
    .filter((e) => !SKIP_EMAIL.test(e) && !/\.(png|jpe?g|gif|svg|webp)$/i.test(e) && !/example\.(com|org)$/.test(e))
    .sort((a, b) => Number(GOOD_EMAIL.test(b)) - Number(GOOD_EMAIL.test(a)))
    .slice(0, 3);
  return { links: linkList.slice(0, 3), emails: emailList };
}

/** Fetch a listing and return { links, emails }; empty lists when the page can't be read. */
export async function findApplyLinks(url, fetchImpl = fetch, { lookup = dnsLookup } = {}) {
  if (!publicHttps(url)) return { links: [], emails: [], read: false };
  const page = await getHtml(url, fetchImpl, lookup).catch(() => null);
  if (!page?.html) return { links: [], emails: [], read: false };
  return { ...readApplyLinks(page.html, page.url), read: true };
}
