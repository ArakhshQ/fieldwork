// listing-sheet.js: owned by the app-core builder; keep the exports.
// Today: opens the posting itself in a new tab. App-core replaces it with the listing sheet
// (desktop inspector, phone bottom sheet) described in docs/design/DIRECTION.md, section 6.8.

import { moment } from './moments.js';

const safeUrl = (value) => {
  try {
    const url = new URL(String(value || ''), window.location.href);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
};

/** Open one listing. item: a search result, or a board row { id, title, company, city, state, url }. */
export function openListing(item, { from = 'discover', returnFocus = null } = {}) {
  void returnFocus;
  if (typeof window === 'undefined' || !item) return Promise.resolve(false);
  moment('listing', { from });
  const url = safeUrl(item.url || item.link);
  if (!url) return Promise.resolve(false);
  const tab = window.open(url, '_blank', 'noopener');
  if (tab) tab.opener = null;
  return Promise.resolve(true);
}
