// Tells the server a page was opened, for the owner's private visit count (lib/visits.mjs).
// Sends the page's address without its ?query, the name of the site that linked here, and a
// ?utm_source= tag when the link carries one. No cookie, nothing stored, nothing about the person.
// Not sent from the phone app, from a browser that asks not to be tracked, or from the owner's.
import { inApp } from './platform.js';

export function countVisit() {
  try {
    if (inApp() || navigator.webdriver || navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
    if (/^\/(admin|contract)(\/|$)/.test(location.pathname)) return;
    try {
      if (localStorage.getItem('fieldwork-not-counted')) return;
    } catch {
      /* storage blocked: count it */
    }
    let ref = '';
    try {
      const host = new URL(document.referrer).host;
      if (host && host !== location.host) ref = host;
    } catch {
      /* no referrer */
    }
    const utm = new URLSearchParams(location.search).get('utm_source') || '';
    fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: location.pathname, ref, utm: utm.slice(0, 40) }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* never in the way of the page */
  }
}
