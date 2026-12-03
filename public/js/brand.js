// The Fieldwork mark: an open door with light coming through, for the opportunities a
// student opens. The door swings a little wider when you change page and when something
// good happens (a reply, an offer). Static markup only; still for reduced-motion users.
import { reducedMotion } from './ui.js';

export const MARK = `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
  <defs><linearGradient id="fw-light" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#9db0ff"/></linearGradient></defs>
  <rect width="32" height="32" rx="9" fill="#0f1730"/>
  <path class="mark-light" d="M9.5 26V14.5a6.5 6.5 0 0 1 13 0V26z" fill="url(#fw-light)"/>
  <path class="mark-door" d="M9.5 14.2 15.5 16.6V28.4L9.5 26z" fill="#2f4bd6"/>
</svg>`;

export function mountBrandMarks() {
  const marks = [...document.querySelectorAll('.brand-mark')];
  for (const m of marks) if (!m.querySelector('svg')) m.innerHTML = MARK;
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
