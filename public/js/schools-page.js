// For Schools page: the custom plan builder, the contact email and the request form.
import { customQuote, money, sliderToStudents, studentsToSlider, niceStep, SLIDER_STEPS, CUSTOM_MIN, CUSTOM_MAX } from './school-pricing.js';

const $ = (id) => document.getElementById(id);

fetch('/api/config')
  .then((r) => r.json())
  .then((config) => {
    const email = config?.schools?.email;
    if (!email) return;
    const p = $('sch-email');
    const a = document.createElement('a');
    a.href = `mailto:${email}?subject=${encodeURIComponent('Fieldwork pilot')}`;
    a.textContent = email;
    p.append('Or email us at ', a, '.');
    p.hidden = false;
  })
  .catch(() => {});

const form = $('sch-form');
const status = $('sch-status');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if ((data.name || '').trim().length < 2 || (data.school || '').trim().length < 2) {
    status.textContent = 'Add your name and your school.';
    return;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((data.email || '').trim())) {
    status.textContent = 'Add a valid work email.';
    form.elements.email.focus();
    return;
  }
  const button = form.querySelector('button[type=submit]');
  button.disabled = true;
  button.textContent = 'Sending…';
  status.textContent = '';
  try {
    const res = await fetch('/api/schools/inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'The request didn’t go through. Try again.');
    const done = document.createElement('div');
    done.className = 'sch-done sch-wide';
    const h = document.createElement('h3');
    h.textContent = 'Request sent';
    const p = document.createElement('p');
    p.textContent = `Thanks, ${data.name.trim().split(' ')[0]}. We’ll write to ${data.email.trim()} within two working days.`;
    done.append(h, p);
    form.replaceChildren(done);
  } catch (err) {
    button.disabled = false;
    button.textContent = 'Send request';
    status.textContent = err.message;
  }
});

// ---- Build your own plan ------------------------------------------------------------
const plan = { students: 1000, years: 1, small: 0, large: 0, launch: false };
const range = $('cb-range');
const number = $('cb-number');
function paintQuote() {
  const q = customQuote(plan);
  $('cb-price').textContent = money(q.perYear);
  $('cb-total').textContent = q.years === 2 ? `${money(q.total)} over two years, billed once a year.` : 'Billed once a year by invoice.';
  $('cb-lines').replaceChildren(
    ...q.lines.map((l) => {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = l.label;
      const amount = document.createElement('span');
      amount.textContent = l.amount < 0 ? `−${money(-l.amount)}` : money(l.amount);
      li.append(label, amount);
      if (l.amount < 0) li.className = 'discount';
      return li;
    }),
  );
  $('cb-pool').textContent = `A shared pool of ${q.pool.toLocaleString('en-US')} AI credits a month for your students.`;
  $('cb-small').textContent = String(q.small);
  $('cb-large').textContent = String(q.large);
  // Show how far along the slider is (the filled part of the track).
  range.style.setProperty('--fill', `${(Number(range.value) / SLIDER_STEPS) * 100}%`);
  range.setAttribute('aria-valuetext', `${q.students.toLocaleString('en-US')} students`);
  return q;
}
// Arrow keys move one clear step (50, 100 or 500 students); Page Up/Down move ten.
range.addEventListener('keydown', (e) => {
  const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
  if (!dir) return;
  e.preventDefault();
  let n = plan.students;
  for (let i = 0; i < Math.abs(dir); i++) {
    const step = niceStep(dir > 0 ? n : n - 1);
    n = Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN, (dir > 0 ? Math.floor(n / step) + 1 : Math.ceil(n / step) - 1) * step));
  }
  plan.students = n;
  number.value = String(n);
  range.value = String(studentsToSlider(n));
  paintQuote();
});
range.addEventListener('input', () => {
  plan.students = sliderToStudents(range.value);
  number.value = String(plan.students);
  paintQuote();
});
number.addEventListener('change', () => {
  const q = customQuote({ ...plan, students: number.value });
  plan.students = q.students;
  number.value = String(q.students);
  range.value = String(studentsToSlider(q.students));
  paintQuote();
});
for (const r of document.querySelectorAll('input[name=years]'))
  r.addEventListener('change', () => {
    plan.years = Number(document.querySelector('input[name=years]:checked').value);
    paintQuote();
  });
for (const step of document.querySelectorAll('.sch-step'))
  step.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-step]');
    if (!b) return;
    const key = step.dataset.for;
    plan[key] = Math.min(10, Math.max(0, plan[key] + Number(b.dataset.step)));
    paintQuote();
  });
$('cb-launch').addEventListener('change', (e) => {
  plan.launch = e.target.checked;
  paintQuote();
});
$('cb-request').addEventListener('click', () => {
  const q = paintQuote();
  const parts = [
    `Custom plan for up to ${q.students.toLocaleString('en-US')} students`,
    q.years === 2 ? 'two-year agreement' : 'one-year agreement',
    q.small ? `${q.small} × 10,000 extra credits a month` : '',
    q.large ? `${q.large} × 50,000 extra credits a month` : '',
    q.launch ? 'launch support' : '',
  ].filter(Boolean);
  const message = form.elements.message;
  const line = `${parts.join(', ')}: ${money(q.perYear)} a year.`;
  message.value = message.value.replace(/^Custom plan for[^\n]*\n?/, '');
  message.value = message.value ? `${line}\n${message.value}` : line;
  const size = form.elements.students;
  size.value = q.students < 2000 ? 'Under 2,000' : q.students <= 10000 ? '2,000 to 10,000' : q.students <= 25000 ? '10,000 to 25,000' : 'Over 25,000';
  $('pilot-title').textContent = 'Request your plan';
  $('pilot').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  setTimeout(() => form.elements.name.focus({ preventScroll: true }), 400);
});
range.value = String(studentsToSlider(plan.students));
paintQuote();
