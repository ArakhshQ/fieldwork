// Glass panels catch the light as the page moves: each panel's highlight sits where a light above the
// screen would fall on it, so it slides across the panel while you scroll. CSS reads --gx and --gy;
// without this script the highlight just stays near the top-left. Still for reduced-motion users.
import { reducedMotion } from './ui.js';

const GLASS = '.action-tile, .tool-tile, .home-connect, .home-roadmap, .plan, .card, .connect-card, .card-surface, .side-recent, .side-meter, .search-mode, .connect-hero, .welcome-art .scan';

export function mountGlass() {
  if (reducedMotion()) return;
  let queued = false;
  const paint = () => {
    queued = false;
    const h = window.innerHeight || 1;
    for (const el of document.querySelectorAll(GLASS)) {
      const r = el.getBoundingClientRect();
      if (r.bottom < -40 || r.top > h + 40 || !r.height) continue;
      // 0 at the top of the screen, 1 at the bottom.
      const t = Math.min(1, Math.max(0, (r.top + r.height / 2) / h));
      el.style.setProperty('--gx', `${Math.round(18 + t * 64)}%`);
      el.style.setProperty('--gy', `${Math.round(-20 + t * 120)}%`);
    }
  };
  const ask = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  };
  window.addEventListener('scroll', ask, { passive: true });
  window.addEventListener('resize', ask);
  window.addEventListener('hashchange', () => setTimeout(ask, 60));
  // Panels are drawn after data arrives; look again shortly after load and after each view change.
  for (const ms of [0, 400, 1500]) setTimeout(ask, ms);
}
