// Photos of the people Internium shows: researchers in Connect, and the professors who run the labs
// and programs in Discover. One rule makes a photo trustworthy: it comes from the person's OWN page
// at their university or organization (.edu, .org, .gov, .ac.xx), and that page labels the image
// with their name. Nothing else counts:
//  - No face recognition, no Google Images, no LinkedIn scraping (LinkedIn forbids it, and a picture
//    found by searching a name can be anyone with that name).
//  - When the page shows several images with their name (a group photo, a lab page), or the image is
//    too small or shaped like a banner or logo, we show no photo. No photo beats the wrong face.
// The image is passed through our server when it's shown (never stored), credited to the page it came
// from, and anyone can ask for theirs to be removed (PHOTO_OPT_OUT).
import { lookup as dnsLookup } from 'node:dns/promises';
import { privateAddress, publicHttps } from './applylinks.mjs';

const UA = 'InterniumPhotos/1.0 (+https://internium.app/privacy)';
export const OFFICIAL_HOST = /\.(edu|org|gov)$|\.(ac|edu)\.[a-z]{2}$/;
export const PAGE_BYTES = 1_500_000;
export const IMAGE_BYTES = 5_000_000;
export const IMAGE_TYPES = /^image\/(jpeg|pjpeg|png|webp|gif|avif)$/;
// File names that are never a portrait.
const NOT_A_FACE =
  /logo|icon|sprite|favicon|banner|header|footer|seal|wordmark|placeholder|silhouette|no[-_ ]?(photo|image|picture)|generic|anonymous|missing|blank|spacer|share|social|twitter|facebook|linkedin|instagram|youtube|background|hero|campus|building|map|signature|qr[-_.]|default-(user|profile|avatar)|user-default/i;
// Words around a name in alt text that still describe one portrait ("Photo of Dr. Rus").
const FILLER = /\b(photo|photograph|picture|image|headshot|head|shot|portrait|profile|of|dr|prof|professor|the)\b/g;
// Alt text that describes more than one person.
const GROUP = /\b(and|with|group|team|members|students|colleagues|lab photo|class)\b|&/i;

export const plain = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const DEGREES = /\b(dr|prof|professor|jr|sr|ii|iii|iv|phd|ph\.d|md|mph|ms|msc|ma|mba|bs|ba|rn|dds|dvm|facs|faan)\b\.?/g;

/** First and last name, from "Jane A. Smith", "SMITH, JANE A" or "Jane Smith, PhD". */
export function nameKey(name) {
  let s = plain(name).trim();
  const [a, b = ''] = s.split(',');
  if (b.replace(DEGREES, ' ').replace(/[^a-z]/g, '')) s = `${b} ${a}`;
  else s = a;
  const parts = s.replace(DEGREES, ' ').split(/[^a-z'-]+/).filter(Boolean);
  return { first: parts[0] || '', last: parts.length > 1 ? parts.at(-1) : '' };
}

const words = (s) => plain(s).replace(/[^a-z'-]+/g, ' ').trim();
/** The person's full name in a piece of text: "Jane Smith", "Jane A. Smith" or "Smith, Jane". An initial only matches an initial. */
export function hasName(text, { first, last }) {
  if (!first || last.length < 2) return false;
  const t = ` ${words(text)} `;
  const f = first.replace(/[^a-z'-]/g, '');
  const l = last.replace(/[^a-z'-]/g, '');
  return new RegExp(` ${f}(?: [a-z'-]+){0,2} ${l} | ${l} ${f} `).test(t);
}

const decode = (s) =>
  String(s)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&nbsp;/g, ' ');
export const textOf = (html) => decode(String(html).replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}
/** The largest image in a srcset ("a.jpg 300w, b.jpg 800w" or "a.jpg 1x, b.jpg 2x"). */
function largest(srcset) {
  let best = null;
  for (const part of String(srcset || '').split(/,\s+/)) {
    const [url, size = '1x'] = part.trim().split(/\s+/);
    const n = Number.parseFloat(size) * (/w$/.test(size) ? 1 : 1000);
    if (url && (!best || n > best.n)) best = { url, n };
  }
  return best?.url || '';
}
const fileOf = (url) => {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
  } catch {
    return '';
  }
};
// One photo often appears in several sizes ("smith-150x150.jpg", ".../styles/large/smith.jpg").
const sameImage = (url) => plain(fileOf(url)).replace(/[-_@]?(\d+x\d+|\d+w|2x|3x|thumb|small|medium|large|full)(?=\.)/g, '').replace(/\.\w+$/, '');

/**
 * The photo that this page labels with this person's name, or null.
 * Most certain first: an image whose alt text is their name (or just their surname, on a page about
 * them); an image file named after them on a page about them; the page's share image when the page's
 * title is their name.
 */
export function pickPhoto(html, pageUrl, name) {
  const who = nameKey(name);
  if (!who.first || who.last.length < 2) return null;
  const doc = String(html || '').slice(0, PAGE_BYTES);
  if (!hasName(textOf(doc), who)) return null; // not a page about them
  const abs = (u) => {
    try {
      const url = new URL(u, pageUrl);
      return url.protocol === 'https:' ? url.href : '';
    } catch {
      return '';
    }
  };
  const lastLetters = who.last.replace(/[^a-z]/g, '');
  const firstLetters = who.first.replace(/[^a-z]/g, '');
  const tiers = { alt: [], file: [], page: [] };
  const title = textOf((doc.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') + ' | ' + textOf((doc.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '');
  const aboutThem = hasName(title, who);
  for (const m of doc.matchAll(/<img\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const src = abs(largest(a['data-srcset'] || a.srcset) || a['data-src'] || a['data-lazy-src'] || a['data-original'] || a.src || '');
    if (!src || /\.svg(\?|$)/i.test(src) || NOT_A_FACE.test(fileOf(src)) || NOT_A_FACE.test(a.class || '')) continue;
    const label = words([a.alt, a.title, a['aria-label']].filter(Boolean).join(' '));
    const rest = ` ${label} `.split(` ${who.first} `).join(' ').split(` ${who.last} `).join(' ');
    // "Rus" or "Photo of Dr. Rus" counts only on a page whose title is their full name.
    const surnameOnly = aboutThem && ` ${label} `.includes(` ${who.last} `) && !rest.replace(FILLER, ' ').trim();
    // A caption with more than a few other words ("… receives an award from …") may show someone else too.
    const short = rest.replace(FILLER, ' ').trim().split(/\s+/).filter(Boolean).length <= 3;
    if (label && (hasName(label, who) || surnameOnly) && short && !GROUP.test(rest)) tiers.alt.push(src);
    else if (aboutThem && lastLetters.length >= 4) {
      const file = plain(fileOf(src)).replace(/[^a-z]/g, ' ');
      const f = ` ${file} `.replace(/\s+/g, ' ');
      if (f.includes(lastLetters) && (f.includes(firstLetters) || new RegExp(`(^| )${firstLetters[0]} ?${lastLetters}|${lastLetters} ?${firstLetters[0]}( |$)`).test(f.trim()))) tiers.file.push(src);
    }
  }
  if (aboutThem) {
    const meta = [...doc.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0]));
    const og = meta.find((x) => /^(og:image|og:image:url|twitter:image)$/i.test(x.property || x.name || ''))?.content;
    const src = og && abs(og);
    if (src && !/\.svg(\?|$)/i.test(src) && !NOT_A_FACE.test(fileOf(src))) tiers.page.push(src);
  }
  for (const how of ['alt', 'file', 'page']) {
    const found = [...new Map(tiers[how].map((u) => [sameImage(u), u])).values()];
    // Images labelled with only their name are all them (a headshot and a card photo): try them in order.
    if (found.length === 1 || (how === 'alt' && found.length)) return { src: found[0], how, candidates: found.slice(0, 3) };
    if (found.length > 1) return null; // several files look like theirs, with nothing saying which: no photo
  }
  return null;
}

/**
 * The same photo at full size, where the site's software makes that easy to ask for: Drupal's
 * ".../files/styles/<size>/public/x.jpg" is a resized copy of ".../files/x.jpg", and WordPress's
 * "x-150x150.jpg" of "x.jpg". Tried first; if it's missing or too big, we use the one on the page.
 */
export function fullSize(src) {
  try {
    const u = new URL(src);
    const drupal = u.pathname.match(/^(.*\/files)\/styles\/[^/]+\/public\/(.+)$/);
    if (drupal) return [`${u.origin}${drupal[1]}/${drupal[2]}`];
    const wp = u.pathname.match(/^(.*\/wp-content\/uploads\/.+?)-\d{2,4}x\d{2,4}(\.\w+)$/);
    if (wp) return [`${u.origin}${wp[1]}${wp[2]}`];
  } catch {
    /* not a URL */
  }
  return [];
}

/** The site's short name for a photo credit: "tufts.edu" for engineering.tufts.edu, "ox.ac.uk". */
export function siteName(url) {
  const labels = new URL(url).hostname.split('.');
  return labels.slice(/^(ac|edu|co|gov|org)$/.test(labels.at(-2)) && labels.length > 2 ? -3 : -2).join('.');
}

/** Width and height from the first bytes of a JPEG, PNG, GIF or WebP, or null. */
export function imageSize(buf) {
  const b = Buffer.from(buf);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const n = b.readUInt32LE(21);
      return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** A portrait we'd show: big enough to be sharp, and not shaped like a banner. */
export function looksLikePortrait(size) {
  if (!size?.width || !size?.height) return false;
  const ratio = size.width / size.height;
  return Math.min(size.width, size.height) >= 120 && ratio <= 1.4 && ratio >= 0.45;
}

/** GET a public https address, following up to 3 redirects, each checked: no private networks. */
export async function safeGet(url, { fetchImpl, lookup = dnsLookup, accept, maxBytes, timeout = 10000 }) {
  let current = publicHttps(url);
  for (let hop = 0; current && hop < 4; hop++) {
    const addrs = await lookup(current.hostname, { all: true }).catch(() => []);
    if (!addrs.length || addrs.some((x) => privateAddress(x.address))) return null;
    const res = await fetchImpl(current.href, { redirect: 'manual', headers: { Accept: accept, 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers?.get?.('location');
      current = next ? publicHttps(new URL(next, current).href) : null;
      continue;
    }
    if (!res.ok) return null;
    const type = String(res.headers?.get?.('content-type') || '').split(';')[0].trim().toLowerCase();
    if (Number(res.headers?.get?.('content-length')) > maxBytes) return null;
    const chunks = [];
    let size = 0;
    if (res.body?.getReader) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(Buffer.from(value));
        size += value.length;
        if (size > maxBytes) {
          reader.cancel().catch(() => {});
          return null;
        }
      }
    } else chunks.push(Buffer.from(await res.arrayBuffer()));
    const body = Buffer.concat(chunks);
    return body.length > maxBytes ? null : { body, type, url: current.href };
  }
  return null;
}
