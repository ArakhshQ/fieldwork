// The experience roadmap screen, and its card on Home.
import { $, el, toast, shortDate, daysUntil, downloadCalendar } from './ui.js';
import { getState, getResume, getRoadmap, setRoadmap, markStep, activitySince, saveProfile } from './store.js';
import { buildRoadmap, stepProgress, YEARS, GOALS } from './roadmap-plan.js';
import { openScoutFor } from './studio.js';
import { searchFor } from './discover.js';
import { icon } from './icons.js';

const today = () => new Date().toISOString().slice(0, 10);

/** What the student has done, counted from `since`. */
function activity(since) {
  const p = getState().profile;
  return {
    ...activitySince(since),
    profile: p.major && p.city && p.level ? 1 : 0,
    resume: getResume() ? 1 : 0,
  };
}

function stepState(r, step) {
  const phase = r.phases.find((p) => p.key === step.phase);
  const since = phase && phase.start > r.created ? phase.start : r.created;
  return stepProgress(step, activity(since), r.done || {});
}

function runAction(r, action) {
  if (!action) return;
  if (action.type === 'scout') openScoutFor({ field: r.field, city: r.city, state: r.state }, { run: false });
  else if (action.type === 'research') searchFor({ q: action.q || r.field, type: 'research', city: '', state: '' });
  else if (action.type === 'tool') location.hash = `#ai/${action.tool}`;
  else if (action.type === 'hash') location.hash = action.hash;
}

// ---- The roadmap screen -----------------------------------------------------------
export function showRoadmap() {
  const root = $('roadmap-root');
  const r = getRoadmap();
  root.replaceChildren(r ? roadmapView(r) : setupForm());
}

function setupForm(previous = null) {
  const p = getState().profile;
  const box = el('section', null, 'rm-setup card-surface');
  box.append(
    el('h1', 'Your experience roadmap'),
    el(
      'p',
      'A plan for the next 12 months, built for your year and field: who to email, what to apply to and when, with each step linked to the tool that does it. It follows the real calendar, like summer research programs closing in February.',
      'rm-lead',
    ),
  );
  const form = el('form', null, 'rm-form');
  form.noValidate = true;
  const field = (label, control) => {
    const l = el('label', null, 'field');
    l.append(el('span', label, 'field-label'), control);
    return l;
  };
  const year = el('select');
  year.name = 'level';
  year.append(Object.assign(el('option', 'Choose your year'), { value: '' }));
  for (const y of YEARS) year.append(Object.assign(el('option', y), { value: y }));
  year.value = YEARS.includes(previous?.level || p.level) ? previous?.level || p.level : '';
  const what = Object.assign(el('input'), { name: 'field', value: previous?.field || p.major || '', placeholder: 'e.g. Biomedical engineering', maxLength: 100 });
  const city = Object.assign(el('input'), { name: 'city', value: previous?.city ?? p.city ?? '', placeholder: 'e.g. Boston', maxLength: 80 });
  const state = Object.assign(el('input'), { name: 'state', value: previous?.state ?? p.state ?? '', placeholder: 'e.g. MA', maxLength: 40 });
  const goals = el('fieldset', null, 'rm-goals');
  goals.append(el('legend', 'What are you looking for?'));
  for (const [k, label] of Object.entries(GOALS)) {
    const l = el('label', null, 'rm-goal');
    const i = Object.assign(el('input'), { type: 'radio', name: 'goal', value: k });
    i.checked = (previous?.goal || 'both') === k;
    l.append(i, el('span', label));
    goals.append(l);
  }
  const go = el('button', previous ? 'Rebuild my roadmap' : 'Build my roadmap', 'button gold');
  const err = el('p', null, 'form-error');
  form.append(field('Your year', year), field('Field or major', what), field('City', city), field('State', state), goals, go, err);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!year.value) return (err.textContent = 'Choose your year.');
    if (what.value.trim().length < 2) return (err.textContent = 'Add your field or major.');
    const goal = form.querySelector('input[name=goal]:checked')?.value || 'both';
    const roadmap = buildRoadmap({ level: year.value, field: what.value.trim(), city: city.value.trim(), state: state.value.trim(), goal, today: today() });
    // Keep finished steps when rebuilding.
    if (previous?.done) roadmap.done = { ...previous.done };
    // The year helps searches and the school dashboard too.
    const fill = { level: year.value, major: p.major || what.value.trim(), city: p.city || city.value.trim(), state: p.state || state.value.trim() };
    if (Object.entries(fill).some(([k, v]) => (p[k] || '') !== v)) saveProfile({ ...p, ...fill });
    setRoadmap(roadmap);
    toast('Your roadmap is ready. Start with the first step.');
    showRoadmap();
    window.scrollTo({ top: 0 });
  });
  box.append(form);
  return box;
}

function roadmapView(r) {
  const wrap = el('div', null, 'rm');
  const states = r.steps.map((s) => ({ step: s, st: stepState(r, s) }));
  const doneCount = states.filter((x) => x.st.complete).length;
  const head = el('header', null, 'rm-head');
  const title = el('div');
  title.append(el('h1', 'Your roadmap'), el('p', [r.level, r.field, [r.city, r.state].filter(Boolean).join(', ')].filter(Boolean).join(', '), 'rm-lead'));
  const meter = el('div', null, 'rm-meter');
  const pct = Math.round((doneCount / Math.max(1, r.steps.length)) * 100);
  meter.setAttribute('role', 'meter');
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', '100');
  meter.setAttribute('aria-valuenow', String(pct));
  meter.setAttribute('aria-label', 'Roadmap progress');
  const bar = el('span');
  bar.style.width = `${pct}%`;
  meter.append(bar);
  const progress = el('div', null, 'rm-progress');
  progress.append(el('strong', `${doneCount} of ${r.steps.length} steps done`), meter);
  const tools = el('div', null, 'row-actions');
  const cal = el('button', null, 'button small ghost');
  cal.type = 'button';
  cal.append(icon('calendar'), el('span', 'Add the dates to my calendar'));
  cal.addEventListener('click', () => {
    downloadCalendar(
      states.filter((x) => !x.st.complete && x.step.due >= today()).map(({ step }) => ({ id: `roadmap-${step.id}`, date: step.due, title: step.title, details: step.detail })),
      'internium-roadmap.ics',
    );
    toast('Calendar file downloaded. Open it to add every step, with a reminder the day before.');
  });
  const redo = el('button', 'Change my roadmap', 'button small ghost');
  redo.type = 'button';
  redo.addEventListener('click', () => $('roadmap-root').replaceChildren(setupForm(r)));
  tools.append(cal, redo);
  head.append(title, progress, tools);
  wrap.append(head, horizon(r, states));

  const now = today();
  for (const ph of r.phases) {
    const section = el('section', null, `rm-phase${now >= ph.start && now <= ph.end ? ' current' : ''}`);
    const h = el('div', null, 'rm-phase-head');
    h.append(el('h2', ph.label), el('span', `${shortDate(ph.start)} to ${shortDate(ph.end)}`, 'fine'));
    section.append(h);
    const list = el('ol', null, 'rm-steps');
    for (const { step, st } of states.filter((x) => x.step.phase === ph.key)) list.append(stepRow(r, step, st));
    section.append(list);
    wrap.append(section);
  }
  wrap.append(el('p', 'Steps tick themselves off as you email, apply and search in Internium. Anything you did elsewhere, tick by hand.', 'fine rm-note'));
  return wrap;
}

// ---- The horizon: twelve months along one line, steps as lights, today brightest ---------
const addMonths = (iso, n) => {
  const d = new Date(`${iso.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Saved deadlines (saved items and applications) inside the window, one pin per item. */
function savedDeadlines(from, to) {
  const { saved, applications } = getState();
  const seen = new Set();
  const out = [];
  for (const x of [...applications, ...saved]) {
    const d = /^\d{4}-\d{2}-\d{2}/.test(x.deadline || '') ? x.deadline.slice(0, 10) : '';
    if (!d || d < from || d > to || seen.has(x.id)) continue;
    seen.add(x.id);
    out.push({ id: x.id, title: x.title, date: d });
  }
  return out.slice(0, 24);
}

function horizon(r, states) {
  const now = today();
  const from = `${(r.created < now ? r.created : now).slice(0, 7)}-01`;
  const to = addMonths(from, 12);
  const span = new Date(to) - new Date(from);
  const at = (iso) => Math.max(0, Math.min(100, ((new Date(`${iso.slice(0, 10)}T12:00:00Z`) - new Date(`${from}T00:00:00Z`)) / span) * 100));
  const box = el('section', null, 'rm-horizon');
  box.setAttribute('aria-label', 'Your next 12 months');
  const scroller = el('div', null, 'rm-scroll');
  const track = el('div', null, 'rm-track');
  // Months along the line.
  for (let i = 0; i <= 12; i++) {
    const m = addMonths(from, i);
    const tick = el('span', null, `rm-month${i === 12 ? ' last' : ''}`);
    tick.style.setProperty('--x', `${at(m)}%`);
    if (i < 12) tick.append(el('span', `${MONTHS[Number(m.slice(5, 7)) - 1]}${m.slice(5, 7) === '01' ? ` ${m.slice(0, 4)}` : ''}`, 'rm-month-name'));
    track.append(tick);
  }
  // The phases as quiet bands above the line.
  for (const ph of r.phases) {
    const a = at(ph.start);
    const b = at(ph.end);
    if (b <= a) continue;
    const band = el('span', null, `rm-band${now >= ph.start && now <= ph.end ? ' current' : ''}`);
    band.style.setProperty('--x', `${a}%`);
    band.style.setProperty('--w', `${b - a}%`);
    band.append(el('span', ph.label, 'rm-band-name'));
    track.append(band);
  }
  track.append(el('span', null, 'rm-line'));
  const past = el('span', null, 'rm-past');
  past.style.setProperty('--w', `${at(now)}%`);
  track.append(past);
  // Each step is a light; done steps are small and steady, the next ones warm, late ones ember.
  for (const { step, st } of states) {
    const days = daysUntil(step.due);
    const kind = st.complete ? 'done' : days < 0 ? 'late' : days <= 14 ? 'soon' : 'next';
    const light = el('button', null, `rm-light ${kind}`);
    light.type = 'button';
    light.style.setProperty('--x', `${at(step.due)}%`);
    const label = `${step.title}, ${st.complete ? 'done' : `by ${shortDate(step.due)}`}`;
    light.setAttribute('aria-label', label);
    light.append(el('span', null, 'rm-dot'), el('span', `${step.title} · ${shortDate(step.due)}`, 'rm-tip'));
    light.addEventListener('click', () => {
      const row = document.getElementById(`rm-step-${step.id}`);
      if (!row) return;
      row.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      row.focus({ preventScroll: true });
      row.classList.remove('flash');
      void row.offsetWidth;
      row.classList.add('flash');
    });
    track.append(light);
  }
  // Saved deadlines, pinned below the line in sodium amber.
  for (const d of savedDeadlines(from, to)) {
    const pin = el('span', null, 'rm-pin');
    pin.style.setProperty('--x', `${at(d.date)}%`);
    pin.setAttribute('role', 'img');
    pin.setAttribute('aria-label', `Saved deadline: ${d.title}, ${shortDate(d.date)}`);
    pin.append(el('span', `${d.title.slice(0, 48)} · ${shortDate(d.date)}`, 'rm-tip'));
    track.append(pin);
  }
  const todayMark = el('span', null, 'rm-today');
  todayMark.style.setProperty('--x', `${at(now)}%`);
  todayMark.append(el('span', `Today, ${shortDate(now)}`, 'rm-today-name'));
  track.append(todayMark);
  scroller.append(track);
  const legend = el('p', null, 'rm-legend');
  legend.append(
    el('span', 'Steps', 'rm-key next'),
    el('span', 'Due within 2 weeks', 'rm-key soon'),
    el('span', 'Done', 'rm-key done'),
    el('span', 'Saved deadlines', 'rm-key pin'),
  );
  box.append(scroller, legend);
  // On a phone the line scrolls sideways: start with today in view.
  requestAnimationFrame(() => {
    if (scroller.scrollWidth > scroller.clientWidth) scroller.scrollLeft = Math.max(0, (at(now) / 100) * scroller.scrollWidth - scroller.clientWidth * 0.25);
  });
  return box;
}

function stepRow(r, step, st) {
  const li = el('li', null, `rm-step${st.complete ? ' done' : ''}`);
  li.id = `rm-step-${step.id}`;
  li.tabIndex = -1;
  const check = el('input');
  check.type = 'checkbox';
  check.checked = st.complete;
  check.setAttribute('aria-label', `Done: ${step.title}`);
  check.disabled = st.complete && !st.manual;
  check.addEventListener('change', () => {
    markStep(step.id, check.checked);
    showRoadmap();
    renderHomeRoadmap();
  });
  const body = el('div', null, 'rm-step-body');
  body.append(el('h3', step.title), el('p', step.detail));
  const meta = el('div', null, 'rm-step-meta');
  const days = daysUntil(step.due);
  meta.append(el('span', st.complete ? 'Done' : days < 0 ? `Was due ${shortDate(step.due)}` : days <= 14 ? `Due ${shortDate(step.due)}` : `By ${shortDate(step.due)}`, `rm-due${!st.complete && days >= 0 && days <= 14 ? ' soon' : ''}`));
  if (step.metric && !st.manual && st.target > 1) {
    const m = el('span', `${st.count} of ${st.target}`, 'rm-count');
    meta.append(m);
  }
  body.append(meta);
  li.append(check, body);
  if (step.action && !st.complete) {
    const b = el('button', step.action.label, 'button small');
    b.type = 'button';
    b.addEventListener('click', () => runAction(r, step.action));
    li.append(b);
  }
  return li;
}

// ---- Home card --------------------------------------------------------------------
export function renderHomeRoadmap() {
  const node = $('home-roadmap');
  if (!node) return;
  const r = getRoadmap();
  if (!r) {
    const box = el('div', null, 'rm-home-empty');
    const text = el('div');
    text.append(el('h2', 'Plan your next 12 months'), el('p', 'Tell us your year and field. Get a step-by-step roadmap for research and internships, timed to real deadlines.'));
    const a = el('a', 'Build my roadmap', 'button gold');
    a.href = '#roadmap';
    box.append(icon('calendar'), text, a);
    node.replaceChildren(box);
    return;
  }
  const next = r.steps
    .map((step) => ({ step, st: stepState(r, step) }))
    .filter((x) => !x.st.complete)
    .sort((a, b) => a.step.due.localeCompare(b.step.due))
    .slice(0, 3);
  const head = el('div', null, 'rm-home-head');
  head.append(el('h2', next.length ? 'Next on your roadmap' : 'Roadmap complete'));
  const a = el('a', 'Open roadmap', 'link-button');
  a.href = '#roadmap';
  head.append(a);
  const list = el('ul', null, 'rm-home-list');
  for (const { step, st } of next) {
    const li = el('li');
    const t = el('div');
    t.append(el('strong', step.title), el('span', `${st.target > 1 && !st.manual ? `${st.count} of ${st.target}, ` : ''}by ${shortDate(step.due)}`, 'fine'));
    li.append(t);
    if (step.action) {
      const b = el('button', step.action.label, 'button small ghost');
      b.type = 'button';
      b.addEventListener('click', () => runAction(r, step.action));
      li.append(b);
    }
    list.append(li);
  }
  node.replaceChildren(head, next.length ? list : el('p', 'Every step is done. Build next year’s roadmap when you’re ready.', 'fine'));
}
