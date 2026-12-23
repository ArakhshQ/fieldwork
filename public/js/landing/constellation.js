// landing/constellation.js: the abstract constellation behind "Meet the people doing the work."
// Dots and hairlines only, no faces and no names. It drifts very slowly while on screen (30 fps cap)
// and is one still frame with reduced motion.
import { reduced, whileVisible } from './fx.js';

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function mountConstellation(canvas) {
  if (!canvas || canvas.dataset.mounted || !canvas.getContext) return;
  canvas.dataset.mounted = '1';
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const rand = rng(20261222);
  // A few clusters (fields of research), loosely linked to each other.
  const centers = [[0.18, 0.3], [0.42, 0.62], [0.7, 0.28], [0.86, 0.7], [0.3, 0.86]];
  const nodes = [];
  centers.forEach(([cx, cy], k) => {
    const n = 7 + Math.floor(rand() * 5);
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const r = 0.03 + rand() * 0.11;
      nodes.push({ x: cx + Math.cos(a) * r * 1.3, y: cy + Math.sin(a) * r, k, s: rand() < 0.16 ? 2.2 : 1 + rand() * 0.6, p: rand() * Math.PI * 2, w: 0.3 + rand() * 0.5 });
    }
  });
  let w = 0;
  let hgt = 0;
  let dpr = 1;
  const size = () => {
    const box = canvas.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    w = box.width;
    hgt = box.height;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(hgt * dpr));
  };
  const draw = (t) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    if (w < 10) return;
    // Wide screens: the constellation gathers on the right, away from the words.
    const wide = w > 900;
    const pts = nodes.map((n) => ({ ...n, X: ((wide ? 0.44 + n.x * 0.56 : n.x) + Math.sin(t * 0.00006 * n.w + n.p) * 0.006) * w, Y: (n.y + Math.cos(t * 0.00005 * n.w + n.p) * 0.008) * hgt }));
    const reach = Math.min(150, w * 0.14);
    ctx.lineWidth = 1;
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i];
        const b = pts[j];
        const d = Math.hypot(a.X - b.X, a.Y - b.Y);
        const lim = a.k === b.k ? reach : reach * 0.75;
        if (d > lim) continue;
        ctx.strokeStyle = `rgba(243, 239, 231, ${(a.k === b.k ? 0.12 : 0.05) * (1 - d / lim)})`;
        ctx.beginPath();
        ctx.moveTo(a.X, a.Y);
        ctx.lineTo(b.X, b.Y);
        ctx.stroke();
      }
    for (const p of pts) {
      const tw = 0.55 + 0.45 * Math.sin(t * 0.0012 * p.w + p.p);
      ctx.fillStyle = p.s > 2 ? `rgba(255, 241, 220, ${0.5 + 0.4 * tw})` : `rgba(243, 239, 231, ${0.22 + 0.2 * tw})`;
      ctx.beginPath();
      ctx.arc(p.X, p.Y, p.s, 0, Math.PI * 2);
      ctx.fill();
      if (p.s > 2) {
        ctx.fillStyle = `rgba(255, 214, 150, ${0.06 * tw})`;
        ctx.beginPath();
        ctx.arc(p.X, p.Y, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };
  size();
  draw(0);
  if (typeof ResizeObserver === 'function')
    new ResizeObserver(() => {
      size();
      draw(performance.now());
    }).observe(canvas);
  if (reduced()) return;
  let on = false;
  let last = 0;
  let raf = 0;
  const tick = (t) => {
    if (!on) return;
    if (t - last > 33) {
      last = t;
      draw(t);
    }
    raf = requestAnimationFrame(tick);
  };
  whileVisible(canvas, (v) => {
    on = v;
    cancelAnimationFrame(raf);
    if (v) raf = requestAnimationFrame(tick);
  });
}
