// Internium for Schools: yearly prices. Shared by the For Schools page and the tests.
// A custom plan always costs more than the fixed plan of the same size: the fixed
// plans are the best value, and a custom plan buys flexibility.

export const FIXED = {
  pilot: { price: 0, seats: 100, pool: 6000 },
  department: { price: 2500, seats: 100, pool: 8000 },
  campus: { price: 6000, seats: 500, pool: 20000 },
};

/** Extra AI credits, added to any plan. `credits` is per month; `price` is per year. */
export const BUNDLES = {
  small: { credits: 10000, price: 2000 },
  large: { credits: 50000, price: 9500 },
};

export const LAUNCH_SUPPORT = 750; // a year
export const TWO_YEAR_DISCOUNT = 0.1;
export const CUSTOM_MIN = 100;
export const CUSTOM_MAX = 50000;

// A platform fee, then a price for each student that drops as the plan grows.
const BASE = 2000;
const STUDENT_RATES = [
  [1000, 10], // students 1 to 1,000
  [5000, 7], // 1,001 to 5,000
  [Infinity, 5], // over 5,000
];
// The shared monthly AI pool: generous for small plans, leaner per student at scale.
const POOL_RATES = [
  [500, 50],
  [2000, 35],
  [Infinity, 20],
];
const MIN_POOL = 10000;

function graduated(n, rates) {
  let total = 0;
  let prev = 0;
  for (const [cap, rate] of rates) {
    if (n <= prev) break;
    total += (Math.min(n, cap) - prev) * rate;
    prev = cap;
  }
  return total;
}

// The slider runs 0 to 1000 and grows faster toward the top, so small schools
// can be set precisely and the largest campuses are still in reach.
export const SLIDER_STEPS = 1000;
export const niceStep = (n) => (n < 2000 ? 50 : n < 10000 ? 100 : 500);
export function sliderToStudents(pos) {
  const t = Math.min(1, Math.max(0, Number(pos) / SLIDER_STEPS));
  const raw = CUSTOM_MIN * (CUSTOM_MAX / CUSTOM_MIN) ** t;
  const step = niceStep(raw);
  return Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN, Math.round(raw / step) * step));
}
export function studentsToSlider(n) {
  const v = Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN, Number(n) || CUSTOM_MIN));
  return Math.round((Math.log(v / CUSTOM_MIN) / Math.log(CUSTOM_MAX / CUSTOM_MIN)) * SLIDER_STEPS);
}

const clampStudents = (n) => Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN, Math.round(Number(n) / 50) * 50 || CUSTOM_MIN));
const count = (n) => Math.min(10, Math.max(0, Math.floor(Number(n) || 0)));

/**
 * The yearly price of a custom plan.
 * @param {{ students: number, years?: 1|2, small?: number, large?: number, launch?: boolean }} o
 */
export function customQuote(o = {}) {
  const students = clampStudents(o.students);
  const years = o.years === 2 ? 2 : 1;
  const small = count(o.small);
  const large = count(o.large);
  const plan = BASE + graduated(students, STUDENT_RATES);
  const lines = [{ label: `Plan for up to ${students.toLocaleString('en-US')} students`, amount: plan }];
  if (small) lines.push({ label: `${small} × 10,000 extra AI credits a month`, amount: small * BUNDLES.small.price });
  if (large) lines.push({ label: `${large} × 50,000 extra AI credits a month`, amount: large * BUNDLES.large.price });
  if (o.launch) lines.push({ label: 'Launch support', amount: LAUNCH_SUPPORT });
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const discount = years === 2 ? Math.round(subtotal * TWO_YEAR_DISCOUNT) : 0;
  if (discount) lines.push({ label: 'Two-year agreement, 10% off', amount: -discount });
  const pool = Math.max(MIN_POOL, graduated(students, POOL_RATES)) + small * BUNDLES.small.credits + large * BUNDLES.large.credits;
  return { students, years, small, large, launch: !!o.launch, lines, perYear: subtotal - discount, total: (subtotal - discount) * years, pool };
}

/** A fixed plan with extra credit bundles. */
export function fixedQuote(plan, { small = 0, large = 0 } = {}) {
  const p = FIXED[plan];
  if (!p) throw new Error('Unknown plan');
  return { perYear: p.price + count(small) * BUNDLES.small.price + count(large) * BUNDLES.large.price, pool: p.pool + count(small) * BUNDLES.small.credits + count(large) * BUNDLES.large.credits };
}

export const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

/**
 * The full yearly price for any plan, as it appears on a contract.
 * @param {{ plan: 'pilot'|'department'|'campus'|'custom', students?: number, small?: number, large?: number, launch?: boolean, years?: 1|2 }} o
 * @returns {{ plan, seats, pool, extra, perYear, total, years, lines }}
 */
export function contractQuote(o = {}) {
  const plan = ['pilot', 'department', 'campus', 'custom'].includes(o.plan) ? o.plan : 'custom';
  if (plan === 'custom') {
    const q = customQuote(o);
    const extra = q.small * BUNDLES.small.credits + q.large * BUNDLES.large.credits;
    return { plan, seats: q.students, pool: q.pool - extra, extra, perYear: q.perYear, total: q.total, years: q.years, lines: q.lines };
  }
  const p = FIXED[plan];
  const years = o.years === 2 ? 2 : 1;
  const small = count(o.small);
  const large = count(o.large);
  const names = { pilot: 'Pilot, one semester', department: 'Department plan', campus: 'Campus plan' };
  const lines = [{ label: `${names[plan]}, up to ${p.seats.toLocaleString('en-US')} students`, amount: p.price }];
  if (small) lines.push({ label: `${small} × 10,000 extra AI credits a month`, amount: small * BUNDLES.small.price });
  if (large) lines.push({ label: `${large} × 50,000 extra AI credits a month`, amount: large * BUNDLES.large.price });
  if (o.launch) lines.push({ label: 'Launch support', amount: LAUNCH_SUPPORT });
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const discount = years === 2 && subtotal ? Math.round(subtotal * TWO_YEAR_DISCOUNT) : 0;
  if (discount) lines.push({ label: 'Two-year agreement, 10% off', amount: -discount });
  const perYear = subtotal - discount;
  return { plan, seats: p.seats, pool: p.pool, extra: small * BUNDLES.small.credits + large * BUNDLES.large.credits, perYear, total: perYear * years, years, lines };
}
