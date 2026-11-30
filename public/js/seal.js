// The Fieldwork seal: a silver foil medallion, like the one on an acceptance letter.
// It drifts and catches the light on Home, turns a notch each time you change page,
// and presses down like a stamp when something good happens. Motion is skipped for
// people who ask for reduced motion.
import { reducedMotion } from './ui.js';

const TAU = Math.PI * 2;
let uid = 0;

const pt = (r, a) => `${(100 + r * Math.cos(a)).toFixed(2)},${(100 + r * Math.sin(a)).toFixed(2)}`;

/** A scalloped rosette edge: valleys on radius r, bulges reaching radius R. */
function scallopPath(r, R, n) {
  let d = `M${pt(r, 0)}`;
  for (let i = 0; i < n; i++) {
    const mid = ((i + 0.5) / n) * TAU;
    const end = ((i + 1) / n) * TAU;
    d += ` Q${pt(R, mid)} ${pt(r, end)}`;
  }
  return d + 'Z';
}

const EDGE = scallopPath(88, 99, 36);

/**
 * Returns the seal as an SVG element. Static markup only (no user data).
 * @param {{ ring?: boolean, label?: string }} opts ring: show the engraved lettering
 */
export function sealSvg({ ring = true, label = 'Fieldwork seal' } = {}) {
  const id = `seal${++uid}`;
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="seal-svg" viewBox="0 0 200 200" role="img" aria-label="${label}">
  <defs>
    <linearGradient id="${id}f" x1="0" y1="0" x2="200" y2="200" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fdfdfe"/><stop offset=".22" stop-color="#c5cad5"/><stop offset=".42" stop-color="#f4f5f8"/>
      <stop offset=".62" stop-color="#9aa2b3"/><stop offset=".8" stop-color="#e8eaf0"/><stop offset="1" stop-color="#aeb4c2"/>
    </linearGradient>
    <linearGradient id="${id}i" x1="0" y1="40" x2="0" y2="160" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#2b3770"/><stop offset="1" stop-color="#121a3e"/>
    </linearGradient>
    <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="${id}c"><path d="${EDGE}"/></clipPath>
    <path id="${id}t" d="M100,100 m-63,0 a63,63 0 1,1 126,0 a63,63 0 1,1 -126,0"/>
  </defs>
  <g class="seal-rim"><path d="${EDGE}" fill="url(#${id}f)" stroke="#8b93a6" stroke-width="1"/>
  <circle cx="100" cy="100" r="80" fill="none" stroke="#7d869b" stroke-width="1.2"/>
  <circle cx="100" cy="100" r="76" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="1"/></g>
  ${
    ring
      ? `<text class="seal-words" font-size="10.5" letter-spacing="1.5" fill="#46506e"><textPath href="#${id}t" textLength="392" lengthAdjust="spacing">FIELDWORK ✦ RESEARCH ✦ INTERNSHIPS ✦ YOUR FIRST YES ✦</textPath></text>
  <circle cx="100" cy="100" r="52" fill="none" stroke="#7d869b" stroke-width="1"/>`
      : ''
  }
  <text x="100" y="${ring ? 121 : 129}" text-anchor="middle" class="seal-letter" font-size="${ring ? 62 : 92}" fill="url(#${id}i)">F</text>
  <g clip-path="url(#${id}c)"><rect class="seal-sheen" x="-70" y="-20" width="60" height="240" fill="url(#${id}s)"/></g>
</svg>`;
  return wrap.firstElementChild;
}

/** Mount the big seal and make it follow the pointer a little. */
export function mountHeroSeal(slot) {
  if (!slot || slot.childElementCount) return;
  const seal = document.createElement('div');
  seal.className = 'seal';
  seal.append(sealSvg({ ring: true }));
  slot.append(seal);
  if (reducedMotion()) return;
  const area = slot.closest('.welcome') || slot;
  let frame = 0;
  area.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const r = seal.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) / innerWidth;
      const y = (e.clientY - (r.top + r.height / 2)) / innerHeight;
      seal.style.setProperty('--ry', `${(x * 26).toFixed(2)}deg`);
      seal.style.setProperty('--rx', `${(-y * 26).toFixed(2)}deg`);
      seal.style.setProperty('--glint', `${(50 + x * 60).toFixed(1)}%`);
    });
  });
  area.addEventListener('pointerleave', () => {
    seal.style.setProperty('--ry', '0deg');
    seal.style.setProperty('--rx', '0deg');
  });
}

/** Small seals in the brand marks; they turn a notch on every page change. */
export function mountBrandSeals() {
  let turn = 0;
  const marks = [...document.querySelectorAll('.brand-mark')];
  for (const m of marks) if (!m.querySelector('svg')) m.replaceChildren(sealSvg({ ring: false, label: '' }));
  for (const svg of document.querySelectorAll('.brand-mark svg')) svg.setAttribute('aria-hidden', 'true');
  window.addEventListener('fieldwork:celebrate', stampSeals);
  window.addEventListener('hashchange', () => {
    if (reducedMotion()) return;
    turn += 40;
    for (const m of marks) m.style.setProperty('--turn', `${turn}deg`);
  });
}

/** Press every visible seal like a stamp (on replies, offers and finished steps). */
export function stampSeals() {
  if (reducedMotion()) return;
  for (const s of document.querySelectorAll('.seal, .brand-mark')) {
    s.classList.remove('stamp');
    void s.offsetWidth;
    s.classList.add('stamp');
  }
}
