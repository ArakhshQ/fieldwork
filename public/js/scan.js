// Home's Local Scout radar: a sweep goes around a grid of streets, each place it passes is checked,
// and the ones with an open posting light up amber. Point at a dot to see what kind of place it is.
// An illustration of how the search works, not real results (the caption says so). The microphone
// sits in its middle (home.js). One still frame for people who turn motion off.
import { el, reducedMotion } from './ui.js';

const KINDS = [
  'Hospital research office',
  'Medical device startup',
  'City planning office',
  'University lab',
  'Engineering firm',
  'Nonprofit',
  'Marketing agency',
  'Public library',
  'Biotech company',
  'Museum',
  'Law office',
  'Software startup',
  'Credit union',
  'Environmental group',
];

// A fixed pseudo-random layout so the picture is the same on every visit.
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function mountScanner(slot) {
  if (!slot || slot.childElementCount) return;
  const wrap = el('figure', null, 'scan');
  const canvas = el('canvas', null, 'scan-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Illustration: Local Scout sweeps the area around you, checks each place’s own website, and keeps the postings that are still open.');
  const tip = el('div', null, 'scan-tip');
  tip.hidden = true;
  const legend = el('figcaption', null, 'scan-legend');
  const checked = el('strong', '0');
  const open = el('strong', '0');
  const l1 = el('span');
  l1.append(checked, document.createTextNode(' places checked'));
  const l2 = el('span', null, 'open');
  l2.append(open, document.createTextNode(' still open'));
  const hint = el('span', 'Illustration', 'scan-hint');
  legend.append(l1, l2, hint);
  let city = '';
  let mouse = null;
  window.addEventListener('fieldwork:scan-city', (e) => {
    city = String(e.detail || '').trim().slice(0, 40);
    if (!running) draw(performance.now());
  });
  wrap.append(canvas, tip, legend);
  slot.append(wrap);

  const rand = rng(20261130);
  const points = Array.from({ length: 34 }, (_, i) => {
    const a = rand() * Math.PI * 2;
    const r = 0.3 + Math.sqrt(rand()) * 0.66;
    return { a, r, kind: KINDS[i % KINDS.length], opens: rand() < 0.42, state: 0, t: 0 };
  });
  // Streets: a tilted grid of short dashes, denser near the middle.
  const streets = [];
  for (let gx = -12; gx <= 12; gx++)
    for (let gy = -12; gy <= 12; gy++) {
      const jx = (rand() - 0.5) * 0.25;
      const jy = (rand() - 0.5) * 0.25;
      streets.push([(gx + jx) / 12, (gy + jy) / 12, rand()]);
    }
  let w = 0;
  let h = 0;
  let dpr = 1;
  let angle = -Math.PI / 2;
  let hover = null;
  let last = 0;
  let running = false;
  let frame = 0;
  let sweeps = 0;

  const size = () => {
    const box = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = box.width;
    h = box.height;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
  };
  const center = () => ({ cx: w / 2, cy: h / 2, R: Math.min(w, h) / 2 - 4 });
  const pos = (p) => {
    const { cx, cy, R } = center();
    return { x: cx + Math.cos(p.a) * p.r * R, y: cy + Math.sin(p.a) * p.r * R };
  };
  const norm = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

  function draw(now) {
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { cx, cy, R } = center();
    if (R <= 10) return; // hidden or not laid out yet
    // The street grid, brighter just behind the sweep.
    const rot = 0.38;
    for (const [sx, sy, k] of streets) {
      const x0 = sx * R;
      const y0 = sy * R;
      const d = Math.hypot(x0, y0);
      if (d > R - 3) continue;
      const x = cx + x0 * Math.cos(rot) - y0 * Math.sin(rot);
      const y = cy + x0 * Math.sin(rot) + y0 * Math.cos(rot);
      const behind = norm(angle - Math.atan2(y - cy, x - cx));
      const lit = behind < 1.2 ? 1 - behind / 1.2 : 0;
      ctx.fillStyle = `rgba(243, 239, 231, ${0.07 + 0.05 * k + lit * 0.18})`;
      ctx.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
    }
    // Rings.
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (R * i) / 3, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(243, 239, 231, ${i === 3 ? 0.16 : 0.07})`;
      ctx.stroke();
    }
    // The sweep: a soft warm wedge trailing the hand.
    if (ctx.createConicGradient) {
      const g = ctx.createConicGradient(angle - 1.3, cx, cy);
      g.addColorStop(0, 'rgba(255, 214, 150, 0)');
      g.addColorStop(0.2, 'rgba(255, 214, 150, 0.16)');
      g.addColorStop(0.207, 'rgba(255, 214, 150, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * R, cy + Math.sin(angle) * R);
    ctx.strokeStyle = 'rgba(255, 236, 205, 0.5)';
    ctx.stroke();
    // Places.
    for (const p of points) {
      const { x, y } = pos(p);
      const age = Math.max(0, (now - p.t) / 1000);
      const near = hover === p || (mouse && Math.hypot(mouse.x - x, mouse.y - y) < 40);
      if (p.state === 0) {
        ctx.beginPath();
        ctx.arc(x, y, near ? 3.2 : 2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(243, 239, 231, 0.28)';
        ctx.fill();
        continue;
      }
      if (p.opens) {
        if (p.state === 1 && age < 1.4) {
          ctx.beginPath();
          ctx.arc(x, y, 4 + age * 18, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 180, 92, ${0.55 * (1 - age / 1.4)})`;
          ctx.stroke();
        }
        const glow = ctx.createRadialGradient(x, y, 0, x, y, 16);
        glow.addColorStop(0, 'rgba(255, 180, 92, 0.45)');
        glow.addColorStop(1, 'rgba(255, 180, 92, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, near ? 5 : 3.6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd29a';
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, near ? 3.4 : 2.4, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(243, 239, 231, 0.32)';
        ctx.stroke();
      }
    }
    if (mouse) {
      const lens = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 56);
      lens.addColorStop(0, 'rgba(255, 236, 205, 0.1)');
      lens.addColorStop(1, 'rgba(255, 236, 205, 0)');
      ctx.fillStyle = lens;
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, 56, 0, Math.PI * 2);
      ctx.fill();
    }
    // Your city's name under the microphone.
    if (city) {
      ctx.font = '560 12px Geist, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(243, 239, 231, 0.78)';
      ctx.fillText(city, cx, cy + 66);
    }
  }

  function tick(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    const prev = angle;
    angle += dt * 0.75;
    if (Math.floor((angle + Math.PI / 2) / (Math.PI * 2)) > Math.floor((prev + Math.PI / 2) / (Math.PI * 2))) {
      sweeps++;
      // After a few turns, start over so the picture keeps moving.
      if (sweeps % 3 === 0) for (const p of points) p.state = 0;
    }
    const span = angle - prev;
    for (const p of points) {
      const passed = norm(angle - p.a) <= span;
      if (passed && p.state === 0) {
        p.state = 1;
        p.t = now;
      } else if (p.state === 1 && now - p.t > 1400) p.state = 2;
    }
    const done = points.filter((p) => p.state);
    checked.textContent = String(done.length);
    open.textContent = String(done.filter((p) => p.opens).length);
    draw(now);
    frame = requestAnimationFrame(tick);
  }
  const start = () => {
    if (running || reducedMotion() || document.hidden) return;
    running = true;
    last = 0;
    frame = requestAnimationFrame(tick);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(frame);
  };

  canvas.addEventListener('pointermove', (e) => {
    const box = canvas.getBoundingClientRect();
    const mx = e.clientX - box.left;
    const my = e.clientY - box.top;
    let best = null;
    let bestD = 18;
    for (const p of points) {
      const { x, y } = pos(p);
      const d = Math.hypot(x - mx, y - my);
      if (d < bestD) {
        best = p;
        bestD = d;
      }
    }
    hover = best;
    mouse = { x: mx, y: my };
    if (best) {
      const { x, y } = pos(best);
      tip.textContent = `${best.kind} · ${best.state === 0 ? 'not checked yet' : best.opens ? 'posting open' : 'nothing open'}`;
      tip.hidden = false;
      tip.style.setProperty('--tx', `${Math.round(x)}px`);
      tip.style.setProperty('--ty', `${Math.round(y)}px`);
    } else tip.hidden = true;
    if (!running) draw(performance.now());
  });
  canvas.addEventListener('pointerleave', () => {
    hover = null;
    mouse = null;
    tip.hidden = true;
  });

  size();
  if (reducedMotion()) {
    angle = Math.PI * 0.85;
    points.forEach((p, i) => (p.state = i % 3 ? 2 : 0));
    const done = points.filter((p) => p.state);
    checked.textContent = String(done.length);
    open.textContent = String(done.filter((p) => p.opens).length);
    draw(0);
  }
  new ResizeObserver(() => {
    size();
    draw(performance.now());
  }).observe(canvas);
  let seen = false;
  new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    if (seen) start();
    else stop();
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : seen && start()));
}
