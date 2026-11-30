// Home's live illustration of Local Scout: a sweep goes around your city, each place it
// passes is checked, and open postings light up. Point at a dot to see what kind of place
// it is. It's an illustration of how the search works, not real results.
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
  canvas.setAttribute('aria-label', 'Illustration: Local Scout sweeps your city, checks each employer’s own page, and keeps the postings that are still open.');
  const tip = el('div', null, 'scan-tip');
  tip.hidden = true;
  const legend = el('figcaption', null, 'scan-legend');
  const checked = el('strong', '0');
  const open = el('strong', '0');
  const l1 = el('span');
  l1.append(checked, document.createTextNode(' places checked'));
  const l2 = el('span', null, 'open');
  l2.append(open, document.createTextNode(' still open'));
  const hint = el('span', 'Point at a dot', 'scan-hint');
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
  const points = Array.from({ length: 30 }, (_, i) => {
    const a = rand() * Math.PI * 2;
    const r = 0.18 + Math.sqrt(rand()) * 0.76;
    return { a, r, kind: KINDS[i % KINDS.length], opens: rand() < 0.62, state: 0, t: 0 };
  });
  // state: 0 not yet checked, 1 just checked (pulse), 2 settled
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
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };
  const center = () => ({ cx: w / 2, cy: h / 2, R: Math.min(w, h) / 2 - 6 });
  const pos = (p) => {
    const { cx, cy, R } = center();
    return { x: cx + Math.cos(p.a) * p.r * R, y: cy + Math.sin(p.a) * p.r * R };
  };

  function draw(now) {
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { cx, cy, R } = center();
    if (R <= 10) return; // hidden or not laid out yet
    // rings and cross
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (R * i) / 4, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(190, 205, 255, ${i === 4 ? 0.16 : 0.07})`;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - R, cy);
    ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R);
    ctx.lineTo(cx, cy + R);
    ctx.strokeStyle = 'rgba(190, 205, 255, 0.05)';
    ctx.stroke();
    // the sweep
    if (ctx.createConicGradient) {
      const g = ctx.createConicGradient(angle - 1.1, cx, cy);
      g.addColorStop(0, 'rgba(90, 120, 255, 0)');
      g.addColorStop(0.17, 'rgba(110, 140, 255, 0.28)');
      g.addColorStop(0.175, 'rgba(110, 140, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * R, cy + Math.sin(angle) * R);
    ctx.strokeStyle = 'rgba(170, 190, 255, 0.55)';
    ctx.stroke();
    // places
    for (const p of points) {
      const { x, y } = pos(p);
      const age = Math.max(0, (now - p.t) / 1000);
      const near = hover === p || (mouse && Math.hypot(mouse.x - x, mouse.y - y) < 46);
      if (p.state === 0) {
        ctx.beginPath();
        ctx.arc(x, y, near ? 3.5 : 2.2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(200, 210, 240, 0.35)';
        ctx.fill();
        continue;
      }
      if (p.opens) {
        if (p.state === 1 && age < 1.2) {
          ctx.beginPath();
          ctx.arc(x, y, 4 + age * 16, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(150, 175, 255, ${0.6 * (1 - age / 1.2)})`;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(x, y, near ? 6 : 4.2, 0, Math.PI * 2);
        ctx.fillStyle = '#e9eeff';
        ctx.shadowColor = 'rgba(130, 160, 255, 0.9)';
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.shadowBlur = 0;
      } else {
        ctx.beginPath();
        ctx.arc(x, y, near ? 3.5 : 2.4, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(200, 210, 240, 0.35)';
        ctx.stroke();
      }
    }
    // the pointer's lens
    if (mouse) {
      const lens = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 60);
      lens.addColorStop(0, 'rgba(160, 180, 255, 0.16)');
      lens.addColorStop(1, 'rgba(160, 180, 255, 0)');
      ctx.fillStyle = lens;
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, 60, 0, Math.PI * 2);
      ctx.fill();
    }
    // your city's name under the center
    if (city) {
      ctx.font = '600 12px Geist, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillText(city, cx, cy + 26);
    }
    // you are here
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 9 + Math.sin(now / 500) * 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.stroke();
  }

  const norm = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  function tick(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    const prev = angle;
    angle += dt * 0.9;
    if (Math.floor((angle + Math.PI / 2) / (Math.PI * 2)) > Math.floor((prev + Math.PI / 2) / (Math.PI * 2))) {
      sweeps++;
      // After a few turns, start over so the picture keeps moving.
      if (sweeps % 4 === 0) for (const p of points) p.state = 0;
    }
    const span = angle - prev;
    for (const p of points) {
      const passed = norm(angle - p.a) <= span;
      if (passed && p.state === 0) {
        p.state = 1;
        p.t = now;
      } else if (p.state === 1 && now - p.t > 1200) p.state = 2;
    }
    const done = points.filter((p) => p.state);
    checked.textContent = String(done.length);
    open.textContent = String(done.filter((p) => p.opens).length);
    draw(now);
    frame = requestAnimationFrame(tick);
  }
  const start = () => {
    if (running || reducedMotion()) return;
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
    hint.hidden = true;
    if (best) {
      const { x, y } = pos(best);
      tip.textContent = `${best.kind} · ${best.state === 0 ? 'not checked yet' : best.opens ? 'posting open' : 'nothing open'}`;
      tip.hidden = false;
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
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
  new IntersectionObserver(([entry]) => (entry.isIntersecting ? start() : stop())).observe(canvas);
}
