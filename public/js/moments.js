// moments.js: owned by the craft builder; keep the exports.
// A "moment" is a sign that the visitor got value (a search with results, a listing opened, a save...).
// Craft decides from these when the offer bar and the trial card may appear.

export const MOMENT_KINDS = Object.freeze(['search', 'peek', 'listing', 'save', 'result', 'tool', 'deadline']);

const counts = new Map();

/** Record a moment and tell the page: window event 'fieldwork:moment', detail { kind, from, ... }. */
export function moment(kind, detail = {}) {
  if (!kind) return;
  counts.set(kind, (counts.get(kind) || 0) + 1);
  if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return;
  const from = detail && detail.from != null ? detail.from : null;
  window.dispatchEvent(new CustomEvent('fieldwork:moment', { detail: { ...detail, kind, from } }));
}

/** Listen for moments; returns a function that stops listening. */
export function onMoment(fn) {
  if (typeof window === 'undefined' || typeof fn !== 'function') return () => {};
  const handler = (event) => fn(event.detail || {});
  window.addEventListener('fieldwork:moment', handler);
  return () => window.removeEventListener('fieldwork:moment', handler);
}

/** How many moments of this kind (or of any kind) happened in this page view. */
export function momentCount(kind) {
  if (kind) return counts.get(kind) || 0;
  let total = 0;
  for (const n of counts.values()) total += n;
  return total;
}
