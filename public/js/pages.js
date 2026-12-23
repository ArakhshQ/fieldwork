// pages.js: small presentation helpers for the standalone pages (pricing, résumé check, about, the
// policies, schools, 404). Everything here is progressive: each page reads well with no script at all.
// - [data-receipt]: the dated trial receipt ("Today, Dec 22: $0.00 … Dec 25: $19.99"), from the device's clock
// - [data-week-dates]: the week pass's own dates ("Dec 22 to Dec 29")
// - [data-toc]: a contents list built from the document's h2s, with the current section lit
// - .ds-seal[data-follow]: the gold sheen follows the pointer on desktop
// - .pg-reveal: sections below the first screen brighten in once
import { renderReceipt, trialDates } from './offer-sheet.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function mountReceipts(root = document) {
  for (const host of root.querySelectorAll('[data-receipt]')) host.replaceChildren(renderReceipt());
}

export function mountWeekDates(root = document) {
  const start = new Date();
  const end = new Date(start.getTime());
  end.setDate(end.getDate() + 7);
  for (const n of root.querySelectorAll('[data-week-dates]')) n.textContent = `${fmt(start)} to ${fmt(end)}`;
}

const slug = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

/** "On this page": one link per h2 of the sheet. Ids already on a heading are kept as they are. */
export function mountToc(root = document) {
  const nav = root.querySelector('[data-toc]');
  const sheet = root.querySelector('[data-toc-source]');
  if (!nav || !sheet) return;
  const heads = [...sheet.querySelectorAll('h2')];
  if (heads.length < 3) return;
  const used = new Set([...document.querySelectorAll('[id]')].map((n) => n.id));
  const list = document.createElement('ol');
  const links = new Map();
  for (const h of heads) {
    if (!h.id) {
      let id = slug(h.textContent) || 'section';
      for (let i = 2; used.has(id); i++) id = `${slug(h.textContent)}-${i}`;
      used.add(id);
      h.id = id;
    }
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#${h.id}`;
    a.textContent = h.textContent.trim();
    li.append(a);
    list.append(li);
    links.set(h, a);
  }
  const title = document.createElement('p');
  title.className = 'ds-eyebrow';
  title.textContent = 'On this page';
  // Phones: a disclosure at the top of the sheet. Desktop: the same list, sticky beside it (CSS decides).
  const box = document.createElement('details');
  box.className = 'pg-toc-box';
  const summary = document.createElement('summary');
  summary.textContent = `On this page · ${heads.length} sections`;
  box.append(summary, list);
  nav.replaceChildren(title, box);
  nav.hidden = false;
  if (matchMedia('(min-width: 1025px)').matches) box.open = true;
  matchMedia('(min-width: 1025px)').addEventListener('change', (e) => (box.open = e.matches));
  list.addEventListener('click', (e) => {
    if (e.target.closest('a') && !matchMedia('(min-width: 1025px)').matches) box.open = false;
  });

  if (!('IntersectionObserver' in window)) return;
  const visible = new Set();
  const light = () => {
    let current = null;
    for (const h of heads) if (h.getBoundingClientRect().top < innerHeight * 0.35) current = h;
    current = current || heads[0];
    for (const [h, a] of links) {
      if (h === current) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    }
  };
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
      light();
    },
    { rootMargin: '0px 0px -55% 0px' },
  );
  for (const h of heads) io.observe(h);
  addEventListener('scroll', () => requestAnimationFrame(light), { passive: true });
  light();
}

/** The seal's brushed sheen turns with the pointer (desktop, fine pointer, motion allowed). */
export function mountSeals(root = document) {
  const seals = [...root.querySelectorAll('.ds-seal[data-follow]')];
  if (!seals.length || reduced() || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let frame = 0;
  let x = 0;
  let y = 0;
  addEventListener(
    'pointermove',
    (e) => {
      x = e.clientX;
      y = e.clientY;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        for (const s of seals) {
          const r = s.getBoundingClientRect();
          const a = (Math.atan2(y - (r.top + r.height / 2), x - (r.left + r.width / 2)) * 180) / Math.PI;
          s.style.setProperty('--seal-angle', `${Math.round(a + 90)}deg`);
        }
      });
    },
    { passive: true },
  );
}

/** Sections below the first screen brighten in once as they arrive. Nothing is hidden without this script. */
export function mountReveals(root = document) {
  const nodes = [...root.querySelectorAll('.pg-reveal')];
  if (!nodes.length || reduced() || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.remove('pg-wait');
        e.target.classList.add('pg-in');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  for (const n of nodes) {
    if (n.getBoundingClientRect().top < innerHeight) continue; // already on screen: leave it be
    n.classList.add('pg-wait');
    io.observe(n);
  }
}

/** The header gains its hairline once the page has scrolled. */
export function mountHeader() {
  const head = document.querySelector('.pg-head');
  if (!head) return;
  const set = () => head.classList.toggle('is-scrolled', scrollY > 8);
  addEventListener('scroll', set, { passive: true });
  set();
}

export { trialDates };

if (typeof document !== 'undefined' && document.body?.classList.contains('pg')) {
  mountReceipts();
  mountWeekDates();
  mountToc();
  mountSeals();
  mountReveals();
  mountHeader();
}
