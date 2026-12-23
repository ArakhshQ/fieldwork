// Everything personal that Internium keeps in the browser, in one list, so signing out, deleting a
// workspace and deleting an account all clear the same things. Adding a new 'fieldwork-…' key
// anywhere in public/js means adding it here too: test/private-data.test.mjs checks.

/** Personal, or access to something paid for. */
export const PRIVATE = [
  'fieldwork-profile',
  'fieldwork-live-saved',
  'fieldwork-applications',
  'fieldwork-owner',
  'fieldwork-last-account',
  'fieldwork-sync', // which version of each item the account has
  'fieldwork-resume',
  'fieldwork-resume-check', // the last free résumé check: its text and the sealed review
  'fieldwork-outreach',
  'fieldwork-employers',
  'fieldwork-activity',
  'fieldwork-roadmap',
  'fieldwork-assist', // work on each application: drafts, form answers, emails
  'fieldwork-app-checks',
  'fieldwork-coach', // the coach chat
  'fieldwork-scout', // the last Local Scout search and its results
  'fieldwork-scout-pending',
  'fieldwork-free-scout-day', // written until December 2026
  'fieldwork-connections', // people saved in Connect, and the emails to them
  'fieldwork-connect-last',
  'fieldwork-connect-history', // the last few Connect searches with their results
  'fieldwork-recent-searches', // the last few Discover searches
  'fieldwork-photo-hidden', // photos they marked "Not them?": names of people they looked at
  'fieldwork-pending-checkout',
  'fieldwork-pro-code',
  'fieldwork-pilot-code', // an invite that hasn't been used yet
  'fieldwork-pilot-join', // they chose to join the pilot and are making an account
  'fieldwork-pilot-welcome', // accounts already shown the Pilot card once
  // For one visit only (sessionStorage):
  'fieldwork-scout-handoff',
  'fieldwork-essay-handoff',
  'fieldwork-app-handoff',
  'fieldwork-connect-ask',
];
/** Keys that end with an application's or account's id. */
export const PRIVATE_PREFIXES = ['fieldwork-ai-send:', 'fieldwork-voice-used:', 'fieldwork-deadline-nudge:'];
/** Stays after signing out: a date, a count or a yes, nothing about the student. */
export const KEPT = [
  'fieldwork-gmail-sent', // today's date and how many emails went out, so the daily limit can't be reset
  'fieldwork-school-visit', // today's date
  'fieldwork-trial-offer', // a yes: the free trial pop-up was shown on this device
  'fieldwork-visit-score', // sessionStorage: a small number, how much this visit got out of the site, so offers wait
  'fieldwork-offer-closed', // sessionStorage: a yes, the offer line was closed for this visit
  'fieldwork-trial-last:', // + the date a free trial ends: its "trial ends soon" pop-up was shown
  'fieldwork-signin-nudged',
  'fieldwork-pilot-offer', // when the pilot pop-up was last turned down
  'fieldwork-notice', // "Signed out.", shown once after the page reloads
  'fieldwork-not-counted', // set on /admin, so the owner's own browsing isn't counted as a visit
  'fieldwork-voice-engine', // 'server' when this browser's own speech recognition didn't work
];

const each = (store, fn) => {
  try {
    fn(store());
  } catch {
    /* storage blocked */
  }
};

/** Remove it all from this browser. The résumé file is separate: clearResumeFile() in resume-file.js. */
export function clearPrivateData() {
  for (const store of [() => localStorage, () => sessionStorage])
    each(store, (s) => {
      const keys = Array.from({ length: s.length }, (_, i) => s.key(i));
      for (const k of keys) if (PRIVATE.includes(k) || PRIVATE_PREFIXES.some((p) => k.startsWith(p))) s.removeItem(k);
    });
}

// What a student would miss, in words. Signed in, these are saved in the account (cloud-save.js).
const ONLY_HERE = [
  ['fieldwork-resume', 'your résumé text'],
  ['fieldwork-connections', 'people you saved in Connect'],
  ['fieldwork-assist', 'your application drafts'],
  ['fieldwork-outreach', 'your professor emails'],
  ['fieldwork-coach', 'your coach chat'],
  ['fieldwork-scout', 'your Local Scout results'],
];
/**
 * What signing out would delete, in words, for the question before it. `kinds` are the items that
 * couldn't be saved to the account (from cloud-save's flush); without it, everything here.
 */
export function onlyInThisBrowser(kinds) {
  const found = [];
  each(
    () => localStorage,
    (s) => {
      for (const [key, words] of ONLY_HERE) {
        if (kinds && !kinds.includes(key.replace('fieldwork-', ''))) continue;
        if (!['', 'null', '[]', '{}', '""'].includes(s.getItem(key) ?? '')) found.push(words);
      }
    },
  );
  return found;
}
