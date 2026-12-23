// Studio instruments: one small live drawing per AI tool (radar, waveform, constellation, paper...).
// Static SVG strings only (no user text), coloured by CSS in studio.css. They animate on hover or
// focus on desktop, and once when scrolled into view on touch screens; never with reduced motion.

const NS = 'http://www.w3.org/2000/svg';

const lines = (ys, x1, x2) => ys.map((y, i) => `<line class="g-ln" x1="${x1}" y1="${y}" x2="${i % 3 === 2 ? x2 - 8 : x2}" y2="${y}"/>`).join('');

const G = {
  // Local Scout: a sweep over a street grid, leaving amber hits.
  radar: `<circle class="g-ring" cx="32" cy="32" r="26"/><circle class="g-ring" cx="32" cy="32" r="17"/><circle class="g-ring" cx="32" cy="32" r="8"/>
    <line class="g-ln" x1="32" y1="4" x2="32" y2="60"/><line class="g-ln" x1="4" y1="32" x2="60" y2="32"/>
    <g class="g-sweep"><path class="g-wedge" d="M32 32 L32 6 A26 26 0 0 1 50.4 13.6 Z"/><line class="g-arm" x1="32" y1="32" x2="32" y2="6"/></g>
    <circle class="g-hit h1" cx="44" cy="20" r="2.4"/><circle class="g-hit h2" cx="18" cy="40" r="2.4"/><circle class="g-hit h3" cx="40" cy="47" r="2.4"/>
    <circle class="g-core" cx="32" cy="32" r="2.2"/>`,
  // Coach: a speech bubble with a voice inside.
  coach: `<path class="g-st" d="M12 14h40a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H30l-9 8v-8h-9a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z"/>
    ${[18, 23, 28, 33, 38, 43, 48].map((x, i) => `<line class="g-bar b${i}" x1="${x}" y1="24" x2="${x}" y2="34"/>`).join('')}`,
  // Connect: a constellation of people doing the work.
  connect: `<path class="g-ln" d="M12 44 L24 22 L38 30 L52 14 M24 22 L30 50 L38 30 M38 30 L50 46"/>
    <circle class="g-star s0" cx="12" cy="44" r="2.2"/><circle class="g-star s1" cx="24" cy="22" r="2.6"/><circle class="g-star s2" cx="38" cy="30" r="3.4"/>
    <circle class="g-star s3" cx="52" cy="14" r="2.2"/><circle class="g-star s4" cx="30" cy="50" r="2"/><circle class="g-star s5" cx="50" cy="46" r="2.4"/>`,
  // Résumé review: a sheet of paper with a scan line passing over it.
  resume: `<rect class="g-paper" x="16" y="8" width="32" height="48" rx="1.5"/>${lines([17, 22, 27, 34, 39, 44, 49], 21, 43)}
    <rect class="g-scan" x="13" y="14" width="38" height="2" rx="1"/>`,
  // Essay review: paper with margin marks appearing.
  essay: `<rect class="g-paper" x="16" y="8" width="32" height="48" rx="1.5"/>${lines([17, 22, 27, 32, 37, 42, 47], 21, 43)}
    <rect class="g-mark m1" x="20" y="20" width="16" height="4" rx="1"/><rect class="g-mark m2" x="24" y="35" width="19" height="4" rx="1"/>
    <path class="g-pen p1" d="M10 19 l3 3 l5-6"/><path class="g-pen p2" d="M10 34 h6"/>`,
  // Application builder: a checklist ticking itself.
  application: [18, 32, 46]
    .map((y, i) => `<rect class="g-box" x="12" y="${y - 5}" width="10" height="10" rx="2.5"/><path class="g-tick t${i}" d="M14.5 ${y} l2.4 2.4 l4.2-5"/><line class="g-ln" x1="28" y1="${y}" x2="${i === 1 ? 46 : 52}" y2="${y}"/>`)
    .join(''),
  // Interview practice: a microphone with its level either side.
  interview: `<rect class="g-st" x="26" y="10" width="12" height="24" rx="6"/><path class="g-st" d="M20 28a12 12 0 0 0 24 0M32 40v8M25 50h14"/>
    ${[[8, 6], [13, 10], [18, 6]].map(([x, h], i) => `<line class="g-bar b${i}" x1="${x}" y1="${28 - h}" x2="${x}" y2="${28 + h}"/><line class="g-bar b${i}" x1="${64 - x}" y1="${28 - h}" x2="${64 - x}" y2="${28 + h}"/>`).join('')}`,
  // Recommendation letters: an envelope closed with a seal.
  letter: `<g class="g-env"><rect class="g-st" x="10" y="18" width="44" height="30" rx="2.5"/><path class="g-st g-flap" d="M10.8 19.5 L32 36 L53.2 19.5"/>
    <circle class="g-seal" cx="32" cy="36" r="5.2"/><circle class="g-seal-ring" cx="32" cy="36" r="3"/></g>`,
  // Email a professor: a small constellation and an envelope going to it.
  outreach: `<path class="g-ln" d="M40 14 L52 22 L46 34 M40 14 L46 34"/><circle class="g-star s0" cx="40" cy="14" r="2.2"/><circle class="g-star s2" cx="52" cy="22" r="3"/><circle class="g-star s4" cx="46" cy="34" r="2"/>
    <g class="g-fly"><rect class="g-st" x="10" y="32" width="24" height="17" rx="2"/><path class="g-st" d="M10.8 33 L22 42 L33.2 33"/></g>`,
};

/** A tool glyph: <span class="st-glyph g-{name}"><svg/></span>, hidden from screen readers. */
export function glyph(name, extra = '') {
  const span = document.createElement('span');
  span.className = `st-glyph g-${name}${extra ? ` ${extra}` : ''}`;
  span.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('fill', 'none');
  svg.innerHTML = G[name] || '';
  span.append(svg);
  return span;
}

/** Fill every [data-glyph] placeholder under root once. */
export function hydrateGlyphs(root = document) {
  for (const slot of root.querySelectorAll('[data-glyph]:not(.st-glyph)')) {
    const g = glyph(slot.dataset.glyph, slot.className);
    slot.replaceWith(g);
  }
}

/** On touch screens, play each glyph once when it scrolls into view. */
export function playOnView(root) {
  if (!root || typeof IntersectionObserver !== 'function') return;
  if (matchMedia('(hover: hover)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-play');
        io.unobserve(e.target);
      }
    },
    { threshold: 0.6 },
  );
  for (const g of root.querySelectorAll('.st-glyph')) io.observe(g);
}

// ---- Large header art for Connect and Local Scout --------------------------------------
// Abstract and deterministic: no faces, no names, no data pretending to be real.

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function constellationSvg() {
  const rnd = seeded(20261222);
  const pts = [];
  while (pts.length < 34) {
    const p = [20 + rnd() * 560, 20 + rnd() * 340];
    if (pts.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 46)) pts.push(p);
  }
  const lines = [];
  pts.forEach((p, i) => {
    const near = pts
      .map((q, j) => [Math.hypot(p[0] - q[0], p[1] - q[1]), j])
      .filter(([, j]) => j !== i)
      .sort((a, b) => a[0] - b[0])
      .slice(0, 2);
    for (const [d, j] of near) if (d < 130 && i < j) lines.push(`<line class="a-ln" x1="${p[0].toFixed(1)}" y1="${p[1].toFixed(1)}" x2="${pts[j][0].toFixed(1)}" y2="${pts[j][1].toFixed(1)}"/>`);
  });
  const stars = pts
    .map((p, i) => `<circle class="a-star${i % 7 === 0 ? ' lit' : ''}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${i % 7 === 0 ? 3.2 : 1.6 + (i % 3) * 0.5}"/>`)
    .join('');
  return `<g class="a-lines">${lines.join('')}</g><g class="a-stars">${stars}</g>`;
}

function radarSvg() {
  const rings = [60, 110, 160, 210].map((r) => `<circle class="a-ring" cx="300" cy="210" r="${r}"/>`).join('');
  const rnd = seeded(7);
  const hits = Array.from({ length: 9 }, (_, i) => {
    const a = rnd() * Math.PI * 2;
    const r = 50 + rnd() * 150;
    return `<circle class="a-hit h${i % 3}" cx="${(300 + Math.cos(a) * r).toFixed(1)}" cy="${(210 + Math.sin(a) * r).toFixed(1)}" r="3"/>`;
  }).join('');
  return `<g class="a-grid">${rings}<line class="a-ring" x1="80" y1="210" x2="520" y2="210"/><line class="a-ring" x1="300" y1="0" x2="300" y2="420"/></g>
    <g class="a-sweep"><path class="a-wedge" d="M300 210 L300 0 A210 210 0 0 1 448.5 61.5 Z"/><line class="a-arm" x1="300" y1="210" x2="300" y2="0"/></g>${hits}<circle class="a-core" cx="300" cy="210" r="4"/>`;
}

/** The art behind a tool header: 'constellation' (Connect) or 'radar' (Local Scout). */
export function heroArt(kind) {
  const span = document.createElement('span');
  span.className = `st-art st-art-${kind}`;
  span.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 600 420');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.innerHTML = kind === 'radar' ? radarSvg() : constellationSvg();
  span.append(svg);
  return span;
}
