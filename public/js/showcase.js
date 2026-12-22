// "See it work" on Home: a student's own words beside what Internium writes from them. Three examples
// (made up, and labelled so). They change by themselves until someone picks one; still for people who
// turn motion off, and never in the way of the page.
import { $, el, reducedMotion } from './ui.js';
import { inApp } from './platform.js';
import { noteTool } from './visit.js';

const EXAMPLES = [
  {
    tab: 'Résumé',
    from: 'On your résumé',
    before: 'Coffee shop job: helped customers, trained 2 new people, closed on weekends.',
    after: 'Served about [number] customers a shift, trained two new baristas and closed the register on weekends.',
    note: 'Same job, said well. Where a number would help, you fill in the real one.',
    cta: ['Check my résumé free', '/resume-check'],
    app: ['Review my résumé', '#ai/resume'],
  },
  {
    tab: 'Email',
    from: 'To a professor',
    before: 'Hello, I’m interested in your lab. I measured coral bleaching in photos for a class. Any openings?',
    after: 'Dear Dr. Rivera, your new project on how coral recovers from heat is what I spent last semester on: I measured bleaching in reef photos for Marine Ecology. Could I help with that work this summer?',
    note: 'Written from the lab’s newest grant and your own classes.',
    cta: ['Find a lab to write to', '#discover', 'research'],
  },
  {
    tab: 'Application',
    from: '“Why this internship?”',
    before: 'I want to learn. I ran sign-up for our food pantry and cut the form from 12 questions to 5.',
    after: 'Your team rebuilt the checkout for first-time buyers. I ran sign-up for our food pantry, and cutting the form from twelve questions to five is what got people through it. I want to do that at your scale.',
    note: 'Reads the real form and listing, then drafts every answer for you to edit.',
    cta: ['Try it free for 3 days', '#plans/trial'],
    pro: true,
    app: ['Open my applications', '#applications'],
  },
];

export function mountShowcase() {
  const box = $('showcase');
  if (!box || box.dataset.built) return;
  box.dataset.built = '1';
  const tabs = el('div', null, 'show-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Examples');
  const stage = el('div', null, 'show-stage');
  stage.id = 'show-stage';
  stage.setAttribute('role', 'tabpanel');
  let at = 0;
  let picked = false;

  const paint = (i, animate) => {
    at = i;
    const x = EXAMPLES[i];
    [...tabs.children].forEach((b, n) => {
      b.setAttribute('aria-selected', String(n === i));
      b.tabIndex = n === i ? 0 : -1;
    });
    const before = el('div', null, 'show-card show-before');
    before.append(el('small', 'You write'), el('p', x.before));
    const after = el('div', null, 'show-card show-after');
    const words = el('p');
    x.after.split(' ').forEach((w, n) => {
      const s = el('span', `${w} `);
      if (animate) s.style.setProperty('--n', String(n));
      words.append(s);
    });
    after.append(el('small', 'Internium writes'), words);
    const foot = el('div', null, 'show-foot');
    const [label, href, go] = (inApp() && x.app) || x.cta;
    const a = el('a', label, 'button');
    a.href = href;
    if (go) a.dataset.go = go;
    a.addEventListener('click', () => noteTool(`Home example: ${x.tab}`));
    foot.append(el('p', x.note), a);
    if (x.pro && !inApp()) foot.append(el('p', 'Then $19.99 a month unless you cancel. Card needed.', 'fine'));
    const body = el('div', null, `show-body${animate ? ' play' : ''}`);
    body.append(el('p', x.from, 'show-from'), before, after, foot);
    stage.replaceChildren(body);
  };

  EXAMPLES.forEach((x, i) => {
    const b = el('button', x.tab);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'show-stage');
    b.addEventListener('click', () => {
      picked = true;
      paint(i, !reducedMotion());
    });
    b.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      picked = true;
      const next = (i + step + EXAMPLES.length) % EXAMPLES.length;
      paint(next, false);
      tabs.children[next].focus();
    });
    tabs.append(b);
  });
  box.append(tabs, stage);
  paint(0, false);

  if (reducedMotion() || !('IntersectionObserver' in window)) return;
  let seen = false;
  new IntersectionObserver((entries) => {
    const now = entries.some((e) => e.isIntersecting);
    if (now && !seen && !picked) paint(at, true);
    seen = now;
  }, { threshold: 0.4 }).observe(stage);
  stage.addEventListener('pointerenter', () => (picked = true));
  setInterval(() => seen && !picked && !document.hidden && box.isConnected && paint((at + 1) % EXAMPLES.length, true), 9000);
}
