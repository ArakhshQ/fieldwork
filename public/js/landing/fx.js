// landing/fx.js: small helpers for Home (numbers that roll, relative times, reveal on scroll, places).
// Everything here respects prefers-reduced-motion: rolls end at once, reveals are instant.

export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;
export const isDesktop = () => typeof matchMedia === 'function' && matchMedia('(min-width: 1025px)').matches;

/** Make an element. Text goes in with textContent only. */
export function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const GLYPHS = {
  arrow: 'M5 12h14m-5.5-5.5L19 12l-5.5 5.5',
  out: 'M14 5h5v5M19 5l-8.5 8.5M17 13.5V18a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4.5',
  bookmark: 'M7 4.5h10a.5.5 0 0 1 .5.5v14.5L12 16l-5.5 3.5V5a.5.5 0 0 1 .5-.5z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  pin: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z M12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z',
  x: 'M6 6l12 12M18 6 6 18',
  replay: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4',
  send: 'M4 12 20 4l-6 16-2.5-6.5z M20 4l-8.5 9.5',
};
/** A 24px line glyph drawn with the icon family's stroke (1.5 px, round). */
export function glyph(name, className = 'lp-glyph') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', className);
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', GLYPHS[name] || '');
  svg.append(path);
  return svg;
}

const fmt = new Intl.NumberFormat('en-US');
export const num = (n) => fmt.format(Math.max(0, Math.round(Number(n) || 0)));
/** Live numbers are rounded down, to the hundred from 1,000 and to the ten below that. */
export function roundDown(n) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  if (v >= 1000) return Math.floor(v / 100) * 100;
  if (v >= 100) return Math.floor(v / 10) * 10;
  return v;
}

const rolling = new WeakMap();
/** Roll a number to its exact value in 900 ms (tabular figures; instant with reduced motion). */
export function rollNumber(node, to, { duration = 900, suffix = '' } = {}) {
  if (!node) return;
  const end = Math.max(0, Math.round(Number(to) || 0));
  const from = Number(node.dataset.value || 0);
  node.dataset.value = String(end);
  cancelAnimationFrame(rolling.get(node) || 0);
  if (reduced() || from === end || document.hidden) {
    node.textContent = num(end) + suffix;
    return;
  }
  const start = performance.now();
  const ease = (t) => 1 - Math.pow(1 - t, 4);
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    node.textContent = num(from + (end - from) * ease(t)) + suffix;
    if (t < 1) rolling.set(node, requestAnimationFrame(step));
  };
  rolling.set(node, requestAnimationFrame(step));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthDay = (d) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
/** "2 h", "3 d" for the last week, then "Dec 14". */
export function relTime(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const mins = Math.max(0, Math.round((now - t) / 60000));
  if (mins < 60) return `${Math.max(1, mins)} min`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  if (days <= 7) return `${days} d`;
  return monthDay(new Date(t));
}
/** Whole days from today (local) to an ISO date (YYYY-MM-DD). */
export function daysTo(isoDate, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
  if (!m) return null;
  const due = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / 86400000);
}
export function dateParts(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
  if (!m) return null;
  return { mon: MONTHS[Number(m[2]) - 1], day: String(Number(m[3])) };
}
/** "checked today", or "checked Dec 20" when the list is older than 36 hours. */
export function checkedLine(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  return now - t <= 36 * 3600000 ? 'checked today' : `checked ${monthDay(new Date(t))}`;
}

/** "Mountain View, CA" -> { city, state }. Takes the first place of a list ("A, CA; B, WA"). */
export function splitPlace(text) {
  const first = String(text || '').split(/;|\bor\b/)[0].trim();
  const m = /^(.*?),\s*([A-Z]{2})\b/.exec(first);
  return m ? { city: m[1].split(',').map((s) => s.trim()).filter(Boolean).pop() || '', state: m[2] } : { city: '', state: '' };
}
/** How many more places a listing names after the first: "A, CA; B, WA; and 4 more" -> 5. */
export function morePlaces(text) {
  const parts = String(text || '').split(';').map((s) => s.trim()).filter(Boolean);
  const extra = /and (\d+) more/i.exec(text || '');
  return Math.max(0, parts.length - 1 - (extra ? 1 : 0)) + (extra ? Number(extra[1]) : 0);
}
/** A program's place from its snippet: "University of North Florida, Jacksonville, FL. Run by …". */
export function programPlace(snippet) {
  const head = String(snippet || '').split('. ')[0];
  const parts = head.split(',').map((s) => s.trim());
  if (parts.length >= 3 && /^[A-Z]{2}$/.test(parts[parts.length - 1])) return { city: parts[parts.length - 2], state: parts[parts.length - 1] };
  return { city: '', state: '' };
}
/** A grant title cut down to the program's name: no "REU Site:", no "Renewal:". */
export function cleanProgram(title) {
  let t = String(title || '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) t = t.replace(/^(renewal|collaborative research|reu site|site|reu)\s*[:\-–]\s*/i, '');
  let reu = false;
  t = t.replace(/^research experiences? for undergraduates(\s*\(reu\))?(\s+site)?(\s+(in|on|at))?\s*[:\-–]?\s*/i, () => {
    reu = true;
    return '';
  });
  if (!t) return String(title || '').trim();
  t = t[0].toUpperCase() + t.slice(1);
  return reu && !/\breu\b/i.test(t) ? `${t} REU` : t;
}

/** Fetch JSON with a timeout; resolves null on any failure (never throws). */
export async function getJSON(url, { signal, timeout = 9000 } = {}) {
  const ctl = new AbortController();
  const stop = setTimeout(() => ctl.abort(), timeout);
  const relay = () => ctl.abort();
  signal?.addEventListener('abort', relay, { once: true });
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (res.status === 429) return { rateLimited: true };
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(stop);
    signal?.removeEventListener('abort', relay);
  }
}

/** Sections rise in once as they come on screen (16 px, 720 ms). Instant without the observer or with reduced motion. */
export function revealOnScroll(nodes) {
  const list = [...nodes];
  if (reduced() || typeof IntersectionObserver === 'undefined') return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.06 },
  );
  for (const n of list) {
    n.classList.add('lp-rv-on');
    io.observe(n);
  }
}

/** Call fn(true/false) as the node enters and leaves the screen (and pause while the tab is hidden). */
export function whileVisible(node, fn, { threshold = 0 } = {}) {
  if (!node) return () => {};
  let seen = false;
  const fire = () => fn(seen && !document.hidden);
  const onVis = () => fire();
  document.addEventListener('visibilitychange', onVis);
  if (typeof IntersectionObserver === 'undefined') {
    seen = true;
    fire();
    return () => document.removeEventListener('visibilitychange', onVis);
  }
  const io = new IntersectionObserver((entries) => {
    seen = entries.some((e) => e.isIntersecting);
    fire();
  }, { threshold });
  io.observe(node);
  return () => {
    io.disconnect();
    document.removeEventListener('visibilitychange', onVis);
  };
}

/** Run when the browser is idle, or after `max` ms at most. */
export function idle(fn, max = 1200) {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: max });
  else setTimeout(fn, Math.min(max, 300));
}
