// "What does 1,000 credits get me?": sliders for each tool, a bar that fills as you add.
// Prices match CREDIT_COST in lib/pro.mjs.
import { countTo } from './motion.js';

export const MONTHLY_CREDITS = 1000;
const TOOLS = [
  { key: 'scout', label: 'Local Scout searches', cost: 90, start: 3, max: 11 },
  { key: 'form', label: 'Application forms filled in', cost: 30, start: 5, max: 33 },
  { key: 'application', label: 'Listings read and checked', cost: 25, start: 8, max: 40 },
  { key: 'review', label: 'Résumé or essay reviews', cost: 20, start: 3, max: 50 },
  { key: 'email', label: 'Emails written', cost: 10, start: 12, max: 100 },
  { key: 'interview', label: 'Interview answers practiced', cost: 5, start: 10, max: 200 },
  { key: 'chat', label: 'Coach messages', cost: 2, start: 30, max: 500 },
];

const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};

/** Build the calculator inside `root`. */
export function mountCreditCalc(root) {
  if (!root || root.childElementCount) return;
  const head = el('div', null, 'cc-head');
  const used = el('strong', '0');
  const total = el('p', null, 'cc-total');
  total.append(used, document.createTextNode(` of ${MONTHLY_CREDITS.toLocaleString()} credits`));
  const bar = el('div', null, 'cc-bar');
  const fill = el('span', null, 'cc-fill');
  bar.append(fill);
  bar.setAttribute('role', 'meter');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(MONTHLY_CREDITS));
  const note = el('p', null, 'cc-note');
  head.append(total, bar, note);
  const list = el('div', null, 'cc-list');
  const values = Object.fromEntries(TOOLS.map((t) => [t.key, t.start]));
  const rows = TOOLS.map((t) => {
    const row = el('label', null, 'cc-row');
    const name = el('span', t.label, 'cc-name');
    const count = el('output', String(t.start), 'cc-count');
    const range = Object.assign(el('input'), { type: 'range', min: '0', max: String(t.max), step: '1', value: String(t.start) });
    range.setAttribute('aria-label', t.label);
    const cost = el('span', `${t.cost} each`, 'cc-cost');
    row.append(name, count, range, cost);
    range.addEventListener('input', () => {
      values[t.key] = Number(range.value);
      count.textContent = range.value;
      paint();
    });
    return { row, range, t };
  });
  for (const r of rows) list.append(r.row);
  root.append(head, list);

  function paint() {
    const sum = TOOLS.reduce((n, t) => n + values[t.key] * t.cost, 0);
    countTo(used, sum);
    const pct = Math.min(100, (sum / MONTHLY_CREDITS) * 100);
    fill.style.width = `${pct}%`;
    bar.setAttribute('aria-valuenow', String(sum));
    bar.classList.toggle('over', sum > MONTHLY_CREDITS);
    note.textContent =
      sum > MONTHLY_CREDITS
        ? `That’s ${(sum - MONTHLY_CREDITS).toLocaleString()} over a month’s credits. Spread it over two months, or use fewer Scout searches.`
        : `${(MONTHLY_CREDITS - sum).toLocaleString()} left over. Credits refill on the 1st of every month.`;
    for (const r of rows) r.range.style.setProperty('--pct', `${(Number(r.range.value) / r.t.max) * 100}%`);
  }
  paint();
}
