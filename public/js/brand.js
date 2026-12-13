// The Internium mark: an open door with light coming through, for the opportunities a
// student opens. The door swings a little wider when you change page and when something
// good happens (a reply, an offer). Static markup only; still for reduced-motion users.
import { reducedMotion } from './ui.js';

export const MARK = `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
  <defs><linearGradient id="fw-light" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset="0.55" stop-color="#e2c36a"/><stop offset="1" stop-color="#a87f22"/></linearGradient><linearGradient id="fw-tile" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f6f9"/><stop offset="0.5" stop-color="#b9bec7"/><stop offset="1" stop-color="#7d838d"/></linearGradient></defs>
  <rect width="32" height="32" rx="9" fill="url(#fw-tile)"/>
  <path class="mark-light" d="M9.5 26V14.5a6.5 6.5 0 0 1 13 0V26z" fill="url(#fw-light)"/>
  <path class="mark-door" d="M9.5 14.2 15.5 16.6V28.4L9.5 26z" fill="#1b1e23"/>
</svg>`;

export function mountBrandMarks() {
  const marks = [...document.querySelectorAll('.brand-mark')];
  // Each mark gets its own gradient names: two marks sharing one name both point at the first, and
  // when that one is hidden (the desktop bar on a phone) the other loses its colours.
  marks.forEach((m, i) => {
    if (!m.querySelector('svg')) m.innerHTML = MARK.replaceAll('fw-light', `fw-light-${i}`).replaceAll('fw-tile', `fw-tile-${i}`);
  });
  const swing = () => {
    if (reducedMotion()) return;
    for (const m of marks) {
      m.classList.remove('swing');
      void m.offsetWidth;
      m.classList.add('swing');
    }
  };
  window.addEventListener('hashchange', swing);
  window.addEventListener('fieldwork:celebrate', swing);
}
