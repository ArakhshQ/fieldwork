// Links opened inside Instagram, TikTok and similar apps use that app's own small browser. Google refuses
// sign-in there ("disallowed_useragent"), so the sign-in window offers email first and says what to do.
const APPS = [
  [/Instagram/, 'Instagram'],
  [/FBAN|FBAV|FB_IAB|Messenger/, 'Facebook'],
  [/musical_ly|TikTok|BytedanceWebview|trill_/i, 'TikTok'],
  [/Snapchat/, 'Snapchat'],
  [/LinkedInApp/, 'LinkedIn'],
  [/Twitter for|TwitterAndroid/, 'X'],
];

/** The app whose browser this is ("Instagram"), or '' in an ordinary browser. */
export function inAppBrowser(ua = globalThis.navigator?.userAgent || '') {
  return APPS.find(([re]) => re.test(ua))?.[1] || '';
}
