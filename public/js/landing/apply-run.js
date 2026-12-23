// landing/apply-run.js: the Apply Run on Home. A scripted look at Pro working on one example listing
// (labelled Example; unknown facts in [brackets]): it reads the listing, checks you qualify, fills the
// form, tailors three résumé lines and drafts the email, then stops at the gold checkpoint
// "Your turn: review and send." Phones: it plays when 40% visible and pauses off screen. Desktop: the
// stage is sticky and the steps follow the scroll. Reduced motion: the finished state, still.
import { h, glyph, reduced, isDesktop, whileVisible } from './fx.js';

const LISTING = {
  title: 'Data Analyst Intern, Summer 2027',
  where: '[Company] · Chicago, IL',
  reqs: [
    ['Studying statistics, economics or a related field', 'Statistics major'],
    ['Comfortable with SQL or Excel', 'SQL, from your class project'],
    ['Available June to August', 'Free from early June'],
    ['Short answer: why this team?', 'Drafted for you next'],
  ],
};
const FORM = [
  ['Full name', '[Your name]'],
  ['School', '[Your school]'],
  ['Major', 'Statistics'],
];
const ANSWER = 'For a statistics class project I analyzed city bike-share data in SQL. I want to do that kind of work on real questions with your team this summer.';
const LINES = [
  ['Class project on bike-share data, used SQL', 'Analyzed city bike-share data in SQL for a statistics class project'],
  ['Cashier at grocery store', 'Handled about [number] checkouts a shift as a cashier at [store]'],
  ['Tutoring', 'Tutored [number] students in [subject] every week'],
];
const EMAIL = {
  to: '[Recruiter’s name]',
  subject: 'Data Analyst Intern: statistics student, free June to August',
  body: 'Hi [Name], I just applied for the Data Analyst Intern role. I analyzed city bike-share data in SQL for a class project, and I’d like to do that work with your team this summer. My résumé is attached. Thank you, [Your name]',
};

const TOTAL = 6; // five steps and the checkpoint

function typeInto(node, text, ms, token, run, delay = 0) {
  if (reduced() || ms <= 0) {
    node.textContent = text;
    return;
  }
  node.textContent = '';
  const start = performance.now() + delay;
  const step = (now) => {
    if (run.token !== token) return;
    const n = Math.max(0, Math.min(text.length, Math.round(((now - start) / ms) * text.length)));
    node.textContent = text.slice(0, n);
    if (n < text.length) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function panel(name, label) {
  const p = h('section', `lp-run-panel is-${name}`);
  p.dataset.panel = name;
  p.setAttribute('aria-label', label);
  return p;
}

function build(host) {
  const stage = h('div', 'lp-run-stage');
  const chrome = h('div', 'lp-run-chrome');
  const ex = h('span', 'ds-badge', 'Example');
  const title = h('div', 'lp-run-listing');
  title.append(h('strong', null, LISTING.title), h('span', null, LISTING.where));
  chrome.append(ex, title);

  // 1–2: the listing, requirements highlight, then each gets its check.
  const listing = panel('listing', 'The listing');
  listing.append(h('p', 'lp-run-label', 'What they ask for'));
  const reqs = h('ul', 'lp-run-reqs');
  for (const [need, you] of LISTING.reqs) {
    const li = h('li');
    const mark = h('span', 'lp-run-tick');
    mark.append(glyph('check'));
    const txt = h('span', 'lp-run-need');
    txt.append(h('span', 'lp-run-mark', need), h('small', null, you));
    li.append(mark, txt);
    reqs.append(li);
  }
  listing.append(reqs);

  // 3: the form fills itself.
  const form = panel('form', 'The application form');
  form.append(h('p', 'lp-run-label', 'Application form'));
  const fields = h('div', 'lp-run-fields');
  const typers = [];
  for (const [label, value] of FORM) {
    const f = h('div', 'lp-run-field');
    const v = h('span', 'lp-run-value');
    typers.push([v, value, 500]);
    f.append(h('span', 'lp-run-flabel', label), v);
    fields.append(f);
  }
  const area = h('div', 'lp-run-field is-area');
  const av = h('span', 'lp-run-value');
  typers.push([av, ANSWER, 1300]);
  area.append(h('span', 'lp-run-flabel', 'Why this team?'), av);
  const file = h('div', 'lp-run-file');
  file.append(h('span', 'lp-run-fileicon'), h('span', null, 'Résumé, tailored for this role.pdf'));
  fields.append(area, file);
  form.append(fields);

  // 4: three résumé lines, before and after, on paper.
  const resume = panel('resume', 'Your résumé, tailored');
  const sheet = h('div', 'ds-paper lp-run-paper');
  sheet.append(h('p', 'lp-run-label', 'Your résumé · 3 lines tailored'));
  const lines = h('ol', 'lp-run-lines');
  for (const [before, after] of LINES) {
    const li = h('li');
    li.append(h('s', 'lp-run-before', before), h('mark', 'lp-run-after', after));
    lines.append(li);
  }
  sheet.append(lines);
  resume.append(sheet);

  // 5: the email, on paper, with a send button that only you can press.
  const email = panel('email', 'The email');
  const mail = h('div', 'ds-paper lp-run-paper lp-run-mail');
  const to = h('p', 'lp-run-mailrow');
  to.append(h('span', null, 'To'), h('strong', null, EMAIL.to));
  const subj = h('p', 'lp-run-mailrow');
  subj.append(h('span', null, 'Subject'), h('strong', null, EMAIL.subject));
  const body = h('p', 'lp-run-body');
  const send = h('button', 'button small', 'Send from your Gmail');
  send.type = 'button';
  send.disabled = true;
  send.prepend(glyph('send'));
  const foot = h('div', 'lp-run-mailfoot');
  foot.append(send, h('span', null, 'You check everything before it’s sent.'));
  mail.append(to, subj, body, foot);
  email.append(mail);

  // The status line at the foot of the stage: what Pro is doing, then the gold checkpoint.
  const check = h('div', 'lp-run-check');
  check.setAttribute('role', 'status');
  const dot = h('span', 'ds-live');
  dot.setAttribute('aria-hidden', 'true');
  const seal = h('span', 'ds-seal s-40');
  seal.setAttribute('aria-hidden', 'true');
  const ct = h('div');
  const what = h('strong');
  const sub = h('span');
  ct.append(what, sub);
  check.append(dot, seal, ct);

  const panels = h('div', 'lp-run-panels');
  panels.append(listing, form, resume, email);
  stage.append(chrome, panels, check);

  const bar = h('div', 'lp-run-bar');
  const segs = h('div', 'lp-run-segs');
  segs.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < TOTAL; i++) segs.append(h('span'));
  const replay = h('button', 'link-button lp-run-replay', 'Replay');
  replay.type = 'button';
  replay.prepend(glyph('replay'));
  bar.append(segs, replay);

  host.replaceChildren(stage, bar);
  return { stage, panels, check, what, sub, segs, replay, typers, body };
}

const STEP_PANEL = ['listing', 'listing', 'form', 'resume', 'email', 'email'];

/** Mount the run into host. opts: { autoplay, steps: <ol> of step names, scroll: the tall scrub wrapper }. */
export function mountApplyRun(host, { autoplay = true, steps = null, scroll = null } = {}) {
  if (!host || host.dataset.mounted) return null;
  host.dataset.mounted = '1';
  const ui = build(host);
  const names = steps ? [...steps.children].map((li) => li.textContent.trim()) : [];
  const run = { step: -1, token: 0, timer: 0, playing: false };

  const paint = (step, animate = true) => {
    step = Math.max(0, Math.min(TOTAL - 1, step));
    if (step === run.step) return;
    const prev = run.step;
    run.step = step;
    run.token++;
    const token = run.token;
    host.dataset.step = String(step);
    for (const p of ui.panels.children) p.classList.toggle('is-on', p.dataset.panel === STEP_PANEL[step]);
    ui.stage.classList.toggle('is-checked', step >= 1);
    ui.stage.classList.toggle('is-done', step >= TOTAL - 1);
    [...ui.segs.children].forEach((s, i) => s.classList.toggle('is-on', i <= step));
    if (steps) [...steps.children].forEach((li, i) => {
      li.classList.toggle('is-done', i < step || (i === step && step === TOTAL - 1));
      li.classList.toggle('is-on', i === step);
      if (i === step) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
    const done = step >= TOTAL - 1;
    ui.check.classList.toggle('is-gold', done);
    ui.what.textContent = done ? 'Your turn: review and send.' : names[step] || '';
    ui.sub.textContent = done ? 'Nothing goes out until you press send.' : `Step ${step + 1} of 5 · on the example listing`;
    const go = animate && !reduced();
    // Each step's own small motion; earlier steps show their finished state.
    let delay = 0;
    if (step >= 2)
      for (const [node, text, ms] of ui.typers) {
        if (step === 2 && prev < 2) typeInto(node, text, go ? ms : 0, token, run, delay);
        else node.textContent = text;
        delay += ms * 0.55;
      }
    else for (const [node] of ui.typers) node.textContent = '';
    if (step >= 4) step === 4 && prev < 4 ? typeInto(ui.body, EMAIL.body, go ? 1600 : 0, token, run) : (ui.body.textContent = EMAIL.body);
    else ui.body.textContent = '';
  };

  const stop = () => {
    run.playing = false;
    clearTimeout(run.timer);
  };
  const play = (from = 0) => {
    stop();
    run.playing = true;
    paint(from);
    const next = () => {
      if (!run.playing) return;
      if (run.step >= TOTAL - 1) return stop();
      run.timer = setTimeout(() => {
        paint(run.step + 1);
        next();
      }, run.step === 1 ? 1600 : 1900);
    };
    next();
  };

  ui.replay.addEventListener('click', () => {
    run.step = -1;
    if (reduced()) return paint(TOTAL - 1, false);
    if (scrubbing()) {
      const top = scroll.getBoundingClientRect().top + scrollY;
      return scrollTo({ top, behavior: 'smooth' });
    }
    play(0);
  });

  if (reduced()) {
    paint(TOTAL - 1, false);
    return { paint };
  }

  // Desktop: the steps follow the scroll through a tall wrapper with a sticky stage.
  const scrubbing = () => !!scroll && isDesktop() && scroll.classList.contains('is-scrub');
  if (scroll) {
    const sync = () => scroll.classList.toggle('is-scrub', isDesktop());
    sync();
    addEventListener('resize', sync, { passive: true });
    let ticking = false;
    const onScroll = () => {
      if (ticking || !scrubbing()) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const r = scroll.getBoundingClientRect();
        const span = Math.max(1, r.height - innerHeight);
        const p = Math.min(1, Math.max(0, -r.top / span));
        paint(Math.min(TOTAL - 1, Math.floor(p * TOTAL * 1.02)));
      });
    };
    addEventListener('scroll', onScroll, { passive: true });
  }

  // Phones and tablets: play once when 40% visible, pause off screen, keep the finished state.
  let started = false;
  paint(0, false);
  whileVisible(host, (on) => {
    if (scrubbing()) return;
    if (on && autoplay && !started) {
      started = true;
      play(0);
    } else if (!on && run.playing) stop();
    else if (on && started && !run.playing && run.step < TOTAL - 1) play(run.step);
  }, { threshold: 0.4 });

  return { paint, play, stop };
}
