// The résumé sheet on Home: a paper page under the lamp where one line changes from what a student
// wrote to what the free check suggests. Made-up examples, labelled Example; the "after" uses only
// facts from the "before", and [brackets] where the student fills in the real thing. The dial counts
// to an example score. Still for people who turn motion off.
import { $, el, reducedMotion } from './ui.js';

const EXAMPLES = [
  {
    before: 'Coffee shop job: helped customers, trained 2 new people, closed on weekends.',
    after: 'Served about [number] customers a shift, trained two new baristas and closed the register on weekends.',
    note: 'Same job, said well.',
  },
  {
    before: 'Responsible for social media for the robotics club.',
    after: 'Ran social media for the robotics club, about [number] posts a month.',
    note: 'Starts with what you did.',
  },
  {
    before: 'Worked on a group project about bridges.',
    after: 'Did [your part] in a [number]-person team project on bridge design.',
    note: 'Says your part of the work.',
  },
];
const SCORE = 68;

function bars(n, cls = '') {
  const li = el('li', null, `sheet-bars ${cls}`);
  li.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < n; i++) li.append(el('span'));
  return li;
}

export function mountShowcase() {
  const box = $('showcase');
  if (!box || box.dataset.built) return;
  box.dataset.built = '1';

  const sheet = el('figure', null, 'sheet ds-paper');
  sheet.setAttribute('aria-label', 'Example: one résumé line before and after the free check');

  const head = el('header', null, 'sheet-head');
  const who = el('div', null, 'sheet-who');
  who.append(el('span', 'Example', 'sheet-ex'), el('strong', '[Your name]', 'sheet-name'), el('span', '[Your school] · Class of [year]', 'sheet-sub'));
  const dialWrap = el('div', null, 'ds-dial-wrap sheet-dial');
  const dial = el('span', null, 'ds-dial');
  dial.setAttribute('aria-hidden', 'true');
  const val = el('span', null, 'ds-dial-value');
  const score = el('strong', '0');
  val.append(score, el('span', 'Example'));
  dialWrap.append(dial, val);
  dialWrap.setAttribute('role', 'img');
  dialWrap.setAttribute('aria-label', `Example score: ${SCORE} out of 100`);
  head.append(who, dialWrap);

  const lines = el('ul', null, 'sheet-lines');
  const fix = el('li', null, 'sheet-fix');
  const before = el('s', null, 'sheet-before');
  const beforeText = el('span');
  before.append(beforeText);
  const after = el('span', null, 'sheet-after');
  const mark = el('mark');
  after.append(mark);
  const note = el('span', null, 'sheet-note');
  fix.append(before, after, note);
  lines.append(bars(2, 'w1'), fix, bars(3, 'w2'));

  const edu = el('ul', null, 'sheet-lines');
  edu.append(bars(2, 'w3'));

  const dots = el('div', null, 'sheet-dots');
  dots.setAttribute('role', 'group');
  dots.setAttribute('aria-label', 'Examples');
  const cap = el('figcaption', 'Example, made up to show the kind of fix the free check writes. Where a number would help, you put in the real one.', 'sheet-cap');

  sheet.append(head, el('p', 'Experience', 'sheet-h'), lines, el('p', 'Skills', 'sheet-h'), edu, dots);
  box.replaceChildren(sheet, cap);

  let at = 0;
  let picked = false;
  let seen = false;
  let next = 0;
  // Each example stays 6.5 s from the moment it is shown; the cycle stops once someone picks one.
  const schedule = () => {
    clearTimeout(next);
    if (!reducedMotion()) next = setTimeout(() => (seen && !picked && !document.hidden && box.isConnected ? paint((at + 1) % EXAMPLES.length, true) : schedule()), 6500);
  };
  const paint = (i, animate) => {
    at = i;
    const x = EXAMPLES[i];
    beforeText.textContent = x.before;
    mark.textContent = x.after;
    note.textContent = x.note;
    fix.classList.remove('play');
    if (animate) {
      void fix.offsetWidth; // restart the strike and the marker
      fix.classList.add('play');
    }
    [...dots.children].forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
    if (animate) schedule();
  };
  EXAMPLES.forEach((x, i) => {
    const b = el('button', null, 'sheet-dot');
    b.type = 'button';
    b.setAttribute('aria-label', `Example ${i + 1} of ${EXAMPLES.length}`);
    b.addEventListener('click', () => {
      picked = true;
      paint(i, !reducedMotion());
    });
    dots.append(b);
  });
  paint(0, false);

  const fill = () => {
    dial.style.setProperty('--p', String(SCORE));
    score.textContent = String(SCORE);
  };
  if (reducedMotion() || !('IntersectionObserver' in window)) return fill();

  let scored = false;
  new IntersectionObserver((entries) => {
    seen = entries.some((e) => e.isIntersecting);
    if (seen && !scored) {
      scored = true;
      sheet.classList.add('is-scoring');
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 900);
        const v = Math.round(SCORE * (1 - Math.pow(1 - t, 3)));
        dial.style.setProperty('--p', String(v));
        score.textContent = String(v);
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      setTimeout(() => paint(at, true), 250);
    }
  }, { threshold: 0.45 }).observe(sheet);
  sheet.addEventListener('pointerenter', () => (picked = true));
  sheet.addEventListener('focusin', () => (picked = true));
}
