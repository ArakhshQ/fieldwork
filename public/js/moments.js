// moments.js
// A "moment" is a sign that the visitor got value (a search with results, a listing opened, a save...).
// offer.js and trial-offer.js decide from these when Pro may be offered (never on the first screen).

export const MOMENT_KINDS = Object.freeze(['search', 'peek', 'listing', 'save', 'result', 'tool', 'deadline', 'read']);

const counts = new Map();

// How much this visit has been worth so far, across pages (this tab only). A real result counts most;
// a deadline coming up is the calendar's doing, not the visitor's, so it counts for nothing.
const WORTH = { result: 4, tool: 2, deadline: 0 };
const SCORE_KEY = 'fieldwork-visit-score';
let score = 0;

export function visitScore() {
  try {
    return Math.max(score, Number(sessionStorage.getItem(SCORE_KEY)) || 0);
  } catch {
    return score;
  }
}

function addScore(kind) {
  score = visitScore() + (WORTH[kind] ?? 1);
  try {
    sessionStorage.setItem(SCORE_KEY, String(score));
  } catch {
    /* storage blocked: this page only */
  }
}

/** Record a moment and tell the page: window event 'fieldwork:moment', detail { kind, from, ... }. */
export function moment(kind, detail = {}) {
  if (!kind) return;
  counts.set(kind, (counts.get(kind) || 0) + 1);
  addScore(kind);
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
