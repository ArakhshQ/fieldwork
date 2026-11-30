// Small interactions that make the app feel alive: a sliding marker under the current
// page in the top bar, a soft light that follows the pointer across cards, and numbers
// that count up when they change. All of it stays still for reduced-motion users.
import { reducedMotion } from './ui.js';

/** The marker that slides to the current link in the desktop top bar. */
export function mountNavMarker() {
  const nav = document.querySelector('.side-nav');
  if (!nav || nav.querySelector('.nav-marker')) return;
  const marker = document.createElement('span');
  marker.className = 'nav-marker';
  marker.setAttribute('aria-hidden', 'true');
  nav.prepend(marker);
  for (const a of nav.querySelectorAll('a')) if (!a.title) a.title = a.textContent.trim().replace(/\s+(Pro|\d+)$/, '');
  const place = () => {
    const cur = nav.querySelector('a[aria-current="page"]');
    const show = !!cur && getComputedStyle(nav).flexDirection === 'row';
    if (marker.hidden === show) marker.hidden = !show;
    if (!show) return;
    marker.style.width = `${cur.offsetWidth}px`;
    marker.style.transform = `translateX(${cur.offsetLeft}px)`;
  };
  window.addEventListener('hashchange', () => requestAnimationFrame(place));
  window.addEventListener('resize', place);
  new MutationObserver((records) => {
    if (records.some((r) => r.target !== marker)) place();
  }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-current', 'hidden'] });
  document.fonts?.ready.then(place);
  place();
}

/** A light that follows the pointer on cards marked .spot (set as CSS variables). */
export function mountSpotlight() {
  if (reducedMotion() || !matchMedia('(hover: hover)').matches) return;
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.spot, .card, .tool-tile, .scout-card, .panel, .plan-pro, .app-card.earned');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
}

/** Count a number up from its old value to the new one. */
export function countTo(node, value) {
  const to = Number(value) || 0;
  const from = Number(node.dataset.value || 0);
  node.dataset.value = String(to);
  if (reducedMotion() || from === to) {
    node.textContent = to.toLocaleString();
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / 700);
    const eased = 1 - (1 - t) ** 3;
    node.textContent = Math.round(from + (to - from) * eased).toLocaleString();
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Tiles lean toward the pointer a little, and Home's grid drifts with it. */
export function mountTilt() {
  if (reducedMotion() || !matchMedia('(hover: hover)').matches) return;
  let raf = 0;
  document.addEventListener('pointermove', (e) => {
    const tile = e.target.closest?.('.action-tile, .tool-tile, .plan-pro');
    const hero = e.target.closest?.('.welcome');
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      for (const t of document.querySelectorAll('.tilting')) if (t !== tile) t.classList.remove('tilting');
      if (tile) {
        const r = tile.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        const amp = tile.classList.contains('plan-pro') ? 3 : 8; // the big Pro card leans less
        tile.classList.add('tilt', 'tilting');
        tile.style.setProperty('--ry', `${(x * amp).toFixed(2)}deg`);
        tile.style.setProperty('--rx', `${(-y * amp).toFixed(2)}deg`);
      }
      if (hero) {
        const r = hero.getBoundingClientRect();
        hero.style.setProperty('--px', `${((e.clientX - r.left) / r.width - 0.5) * -18}px`);
        hero.style.setProperty('--py', `${((e.clientY - r.top) / r.height - 0.5) * -18}px`);
      }
    });
  });
  document.addEventListener('pointerout', (e) => {
    const tile = e.target.closest?.('.action-tile, .tool-tile, .plan-pro');
    if (tile && !tile.contains(e.relatedTarget)) tile.classList.remove('tilting');
  });
}
