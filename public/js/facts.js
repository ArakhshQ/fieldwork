// What a result says about itself, read once and shown the same way everywhere (result cards,
// the listing sheet, the shortlist and the compare table): its kind, a monogram, where it is,
// pay, the deadline and the receipts that say where each fact came from.
// Nothing here is invented: an unknown stays unknown and is said plainly.
import { daysUntil, safeLink } from './ui.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'internship' | 'program' | 'lab' | 'web'. Board rows and saved snapshots work too. */
export function kindOf(r = {}) {
  if (r.group === 'labs' || /lab/i.test(r.kind || '')) return 'lab';
  if (r.group === 'programs' || /research|program|reu/i.test(r.kind || '')) return 'program';
  if (r.group === 'listings' || /intern|co-?op/i.test(r.kind || '') || r.company) return 'internship';
  return 'web';
}

export const KIND_LABEL = { internship: 'Internship', program: 'Summer program', lab: 'New lab', web: 'From the web' };

/** The name to show for who runs it: the employer, the host school, or the lab's institution. */
export function hostOf(r = {}) {
  if (kindOf(r) === 'lab') return r.institution || r.host || '';
  return r.company || r.host || r.organization || r.org || '';
}

/** The title to show: a lab's research project when it has one. */
export function titleOf(r = {}) {
  if (kindOf(r) === 'lab' && r.pi && r.projectTitle) return r.projectTitle;
  return r.title || r.url || 'Untitled';
}

/** Two letters for the monogram squircle: "Mass General Brigham" → "MG", "Stripe" → "ST". */
export function monogram(name = '') {
  const words = String(name)
    .replace(/\b(the|of|and|at|for|university|college|inc|llc|co)\b\.?/gi, ' ')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (!words.length) return '·';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

const STATE_CODES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));

/** Where it is: { city, state, remote, text } or null when the record doesn't say. */
export function placeOf(r = {}) {
  if (r.city && r.state) return { city: r.city, state: r.state, remote: !!r.remote, text: `${r.city}, ${r.state}` };
  const loc = String(r.location || '').trim();
  if (r.remote && !loc) return { city: '', state: '', remote: true, text: 'Remote' };
  if (loc) {
    const first = loc.split(/;|\s\|\s/)[0].trim();
    const m = first.match(/^(.+?),\s*([A-Z]{2})\b/);
    if (m && STATE_CODES.has(m[2])) return { city: m[1].trim(), state: m[2], remote: !!r.remote || /remote/i.test(loc), text: first + (loc.includes(';') ? ' +' : '') };
    return { city: '', state: '', remote: !!r.remote || /remote/i.test(loc), text: first };
  }
  // Programs and labs carry their place in the record's first lines: "Harvard Medical School, Boston, MA."
  const m = String(r.snippet || '').match(/(?:^|[,.”]\s)([A-Z][A-Za-z.'’ -]{1,40}?),\s([A-Z]{2})\.(?:\s|$)/);
  if (m && STATE_CODES.has(m[2])) return { city: m[1].trim(), state: m[2], remote: false, text: `${m[1].trim()}, ${m[2]}` };
  return null;
}

/** "Airbnb · San Francisco, CA" */
export function whereLine(r = {}) {
  const place = placeOf(r);
  return [hostOf(r), place?.text].filter(Boolean).join(' · ');
}

/** A stated amount of pay, as a short fact: "$7,000 stipend", or ''. */
export function payOf(r = {}) {
  const text = String(r.fundingEvidence || '');
  const m = text.match(/\$\s?[\d,]+(?:\.\d+)?(?:\s?k)?(?:\s*(?:–|-|to)\s*\$?\s?[\d,]+(?:\.\d+)?)?(?:\s*(?:an?|per|\/)\s*(?:hour|hr|week|wk|month|year))?(?:\s+(?:stipend|a week|weekly|per week))?/i);
  if (!m) return '';
  let out = m[0].replace(/\s+/g, ' ').trim();
  if (!/stipend|hour|hr|week|wk|month|year/i.test(out) && /stipend/i.test(text)) out += ' stipend';
  return out;
}

/** The deadline: { date, days, text, soon, passed } or null. */
export function deadlineOf(r = {}) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(r.deadline || '') ? r.deadline : '';
  if (!date) return null;
  const days = daysUntil(date);
  const [y, m, d] = date.split('-').map(Number);
  const md = `${MONTHS[m - 1]} ${d}`;
  const passed = days !== null && days < 0;
  const left = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `${days} days`;
  return {
    date,
    days,
    year: y,
    md,
    passed,
    soon: !passed && days !== null && days <= 14,
    text: passed ? `Closed ${md}` : `Apply by ${md} · ${left}`,
    short: passed ? 'Closed' : days === 0 ? 'Due today' : days === 1 ? '1 day' : `${days} days`,
  };
}

const monthDay = (iso) => {
  const t = new Date(iso);
  return Number.isNaN(t.valueOf()) ? '' : `${MONTHS[t.getMonth()]} ${t.getDate()}`;
};
const monthYear = (iso) => {
  const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso}T12:00:00` : iso);
  return Number.isNaN(t.valueOf()) ? '' : `${MONTHS[t.getMonth()]} ${t.getFullYear()}`;
};

/** NSF or NIH, from the record. */
function agency(r) {
  const s = `${r.id || ''} ${r.sourceType || ''} ${r.host || ''} ${r.url || ''}`;
  return /nih/i.test(s) ? 'NIH' : /nsf/i.test(s) ? 'NSF' : '';
}

/** The award number, when the record has one: "2545517". */
function awardNo(r) {
  const m = String(r.id || '').match(/:(\w+)$/);
  return m && /\d{5,}/.test(m[1]) ? m[1] : '';
}

/**
 * The receipt line for a card: one short sentence saying where the listing came from.
 * "Listed on Airbnb’s job board · checked Nov 18" · "Deadline read from the program’s own page" · "New NIH grant, Dec 2026"
 */
export function receiptOf(r = {}) {
  const kind = kindOf(r);
  if (kind === 'internship') {
    const checked = monthDay(r.checkedAt || r.foundAt);
    const host = hostOf(r);
    return { live: true, text: `${host ? `Listed on ${host}’s job board` : 'Listed on the employer’s job board'}${checked ? ` · checked ${checked}` : ''}` };
  }
  if (kind === 'program') {
    if (r.deadline && /program’s own page|program's own page/i.test(r.deadlineEvidence || '')) return { live: true, text: 'Deadline read from the program’s own page' };
    const a = agency(r);
    const until = r.fundedThrough ? monthYear(r.fundedThrough) : '';
    return { live: true, text: `${a ? `${a} funding` : 'Current funding'}${until ? ` through ${until}` : ''}` };
  }
  if (kind === 'lab') {
    const a = agency(r);
    const when = r.awardDate ? monthYear(r.awardDate) : '';
    return { live: false, text: `New ${a ? `${a} ` : ''}grant${when ? `, ${when}` : ''} · no posting, you write to them` };
  }
  let host = '';
  try {
    host = new URL(r.url).hostname.replace(/^www\./, '');
  } catch {
    /* no address */
  }
  return { live: false, text: host ? `Found on ${host}` : 'Found on the web' };
}

/**
 * The source trail for the listing sheet: every fact we have, each with where it came from,
 * and the unknowns said plainly. [{ label, text, href?, unknown? }]
 */
export function sourceTrail(r = {}) {
  const kind = kindOf(r);
  const out = [];
  const host = hostOf(r);
  if (kind === 'internship') {
    const checked = monthDay(r.checkedAt || r.foundAt);
    out.push({ label: 'Source', text: `${host ? `${host}’s own job board` : 'The employer’s own job board'}${checked ? ` · checked ${checked}` : ''}`, href: safeLink(r.url) });
    if (r.postedAt) out.push({ label: 'Posted', text: monthDay(r.postedAt) || 'Date not stated' });
  }
  if (kind === 'program') {
    const site = safeLink(r.url) && !/(^|\.)(nsf|nih)\.gov$/.test(hostname(r.url));
    out.push({ label: 'Program page', text: site ? `Read from ${hostname(r.url)}` : 'No official page found yet', href: site ? safeLink(r.url) : null, unknown: !site });
    const a = agency(r);
    const no = awardNo(r);
    const award = safeLink(r.awardUrl || (/(^|\.)(nsf|nih)\.gov$/.test(hostname(r.url)) ? r.url : ''));
    if (a || no) out.push({ label: 'Funding', text: `${a ? `${a} award` : 'Award'}${no ? ` ${no}` : ''}${r.fundedThrough ? ` · funded to ${monthYear(r.fundedThrough)}` : ''}`, href: award });
  }
  if (kind === 'lab') {
    const a = agency(r);
    const no = awardNo(r);
    out.push({ label: 'Grant', text: `${a ? `${a} ` : ''}${no ? `award ${no}` : 'award'}${r.awardDate ? ` · ${monthYear(r.awardDate)}` : ''}`, href: safeLink(r.url) });
    out.push({ label: 'Opening', text: 'No posting. A short, specific email is the way in.', unknown: true });
  }
  if (kind === 'web') out.push({ label: 'Source', text: `Found on ${hostname(r.url) || 'the web'}`, href: safeLink(r.url) });
  if (kind !== 'lab') {
    const dl = deadlineOf(r);
    if (dl) out.push({ label: 'Deadline', text: `${dl.passed ? 'Closed' : `Apply by ${dl.md}, ${dl.year}`}${/own page/i.test(r.deadlineEvidence || '') ? ' · read on the program’s page' : ''}`, soon: dl.soon });
    else out.push({ label: 'Deadline', text: kind === 'internship' ? 'Not stated. Open roles can close at any time.' : 'No deadline on its page yet.', unknown: true });
    const pay = payOf(r);
    out.push(pay ? { label: 'Pay', text: `${pay}${/own page/i.test(r.fundingEvidence || '') ? ' · from the program’s page' : ''}` } : { label: 'Pay', text: 'Not stated', unknown: true });
  }
  return out;
}

export function hostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Short facts for the chip row: [{ text, tone }] where tone is '' | 'soon' | 'live' | 'gold'. */
export function factChips(r = {}) {
  const out = [];
  const place = placeOf(r);
  if (place?.remote || r.remote) out.push({ text: 'Remote' });
  const pay = payOf(r);
  if (pay) out.push({ text: pay, tone: 'live' });
  if (r.season) out.push({ text: r.season });
  const dl = deadlineOf(r);
  if (dl) out.push({ text: dl.text, tone: dl.soon ? 'soon' : '' });
  return out;
}
