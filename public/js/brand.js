// The Fieldwork mark: a flag planted on ultramarine, for the place you've claimed.
// The flag ripples when you change page and when something good happens (a reply, an offer).
// Static markup only; motion is skipped for reduced-motion users.
import { reducedMotion } from './ui.js';

const MARK = `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
  <defs><linearGradient id="fw-mark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a58f0"/><stop offset="1" stop-color="#2238b0"/></linearGradient></defs>
  <rect width="32" height="32" rx="9" fill="url(#fw-mark)"/>
  <path d="M10.5 7.5v17.5" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
  <path class="mark-flag" d="M11 8.2c2.6-1.4 5.2 1.3 8 0s3.4-.6 3.4-.6v8s-.8-.8-3.4.6-5.4-1.4-8 0z" fill="#fff"/>
</svg>`;

export function mountBrandMarks() {
  const marks = [...document.querySelectorAll('.brand-mark')];
  for (const m of marks) if (!m.querySelector('svg')) m.innerHTML = MARK;
  const wave = () => {
    if (reducedMotion()) return;
    for (const m of marks) {
      m.classList.remove('wave');
      void m.offsetWidth;
      m.classList.add('wave');
    }
  };
  window.addEventListener('hashchange', wave);
  window.addEventListener('fieldwork:celebrate', wave);
}
