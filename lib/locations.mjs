// Turning messy job-board location strings into US city/state pairs, and
// measuring distance between cities. City coordinates come from the
// MIT-licensed US-Cities-Database (see data/LICENSE-us-cities.txt).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts',
  MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
  NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', PR: 'Puerto Rico', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
const BY_NAME = Object.fromEntries(Object.entries(STATES).map(([k, v]) => [v.toLowerCase(), k]));

// Shorthand that job boards use instead of a city and state.
const ALIASES = {
  nyc: ['New York', 'NY'],
  'new york city': ['New York', 'NY'],
  manhattan: ['New York', 'NY'],
  brooklyn: ['Brooklyn', 'NY'],
  sf: ['San Francisco', 'CA'],
  'sf bay area': ['San Francisco', 'CA'],
  'bay area': ['San Francisco', 'CA'],
  'san francisco bay area': ['San Francisco', 'CA'],
  'silicon valley': ['San Jose', 'CA'],
  'greater boston': ['Boston', 'MA'],
  'boston area': ['Boston', 'MA'],
  la: ['Los Angeles', 'CA'],
  'greater los angeles': ['Los Angeles', 'CA'],
  'washington dc': ['Washington', 'DC'],
  'washington, d.c.': ['Washington', 'DC'],
  dc: ['Washington', 'DC'],
};
// Well-known cities that boards often list without a state.
const MAJOR = {
  'new york': 'NY', boston: 'MA', cambridge: 'MA', somerville: 'MA', waltham: 'MA',
  'san francisco': 'CA', 'los angeles': 'CA', 'san jose': 'CA', 'palo alto': 'CA',
  'mountain view': 'CA', 'menlo park': 'CA', 'redwood city': 'CA', 'san mateo': 'CA',
  sunnyvale: 'CA', 'santa clara': 'CA', oakland: 'CA', berkeley: 'CA', 'san diego': 'CA',
  irvine: 'CA', 'santa monica': 'CA', seattle: 'WA', bellevue: 'WA', chicago: 'IL',
  austin: 'TX', dallas: 'TX', houston: 'TX', denver: 'CO', boulder: 'CO', atlanta: 'GA',
  miami: 'FL', philadelphia: 'PA', pittsburgh: 'PA', washington: 'DC', 'jersey city': 'NJ',
  princeton: 'NJ', stamford: 'CT', 'new haven': 'CT', providence: 'RI', 'ann arbor': 'MI',
  detroit: 'MI', raleigh: 'NC', durham: 'NC', 'salt lake city': 'UT', portland: 'OR',
  phoenix: 'AZ', minneapolis: 'MN', baltimore: 'MD', nashville: 'TN', columbus: 'OH',
};
// Boards often name the metro or neighbourhood; map to a city in the table.
const CITY_FIX = { 'new york city': 'new york', 'st. louis': 'saint louis', 'st louis': 'saint louis' };

let cities = null;
function table() {
  if (!cities) {
    const file = fileURLToPath(new URL('../data/us-cities.json', import.meta.url));
    try {
      cities = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      cities = {};
    }
  }
  return cities;
}

export const stateCode = (value) => {
  if (!value) return '';
  const v = String(value).trim();
  if (STATES[v.toUpperCase()] && v.length === 2) return v.toUpperCase();
  return BY_NAME[v.toLowerCase()] || '';
};
export const stateName = (code) => STATES[code] || '';

// Towns students mean when they give no state, although other states have a town of the same name.
const WELL_KNOWN = Object.fromEntries(
  (
    'New York NY|Los Angeles CA|Chicago IL|Houston TX|Phoenix AZ|Philadelphia PA|San Antonio TX|San Diego CA|Dallas TX|Austin TX|San Jose CA|' +
    'Jacksonville FL|Fort Worth TX|Columbus OH|Charlotte NC|Indianapolis IN|San Francisco CA|Seattle WA|Denver CO|Washington DC|Nashville TN|' +
    'Oklahoma City OK|El Paso TX|Boston MA|Portland OR|Las Vegas NV|Detroit MI|Memphis TN|Louisville KY|Baltimore MD|Milwaukee WI|Albuquerque NM|' +
    'Tucson AZ|Fresno CA|Sacramento CA|Kansas City MO|Mesa AZ|Atlanta GA|Omaha NE|Colorado Springs CO|Raleigh NC|Miami FL|Minneapolis MN|Tulsa OK|' +
    'Cleveland OH|New Orleans LA|Tampa FL|Honolulu HI|Pittsburgh PA|Cincinnati OH|Saint Louis MO|Orlando FL|Buffalo NY|Madison WI|Durham NC|' +
    'Richmond VA|Salt Lake City UT|Boise ID|Cambridge MA|Ann Arbor MI|Providence RI|New Haven CT|Hanover NH|Princeton NJ|Ithaca NY|Palo Alto CA|' +
    'Berkeley CA|Rochester NY|Hartford CT|Newark NJ|Birmingham AL|Charleston SC|Des Moines IA|Anchorage AK|Burlington VT|Syracuse NY|Albany NY|' +
    'Lexington KY|Knoxville TN|Dayton OH|Akron OH|Toledo OH|Spokane WA|Tacoma WA|Oakland CA|Long Beach CA|Irvine CA|Santa Barbara CA|Boulder CO|' +
    'Chapel Hill NC|Evanston IL|Bethesda MD|Arlington VA|Saint Paul MN|Lincoln NE|Baton Rouge LA|Little Rock AR|Jackson MS|Santa Fe NM|Reno NV'
  )
    .split('|')
    .map((x) => [x.slice(0, -3).toLowerCase(), x.slice(-2)]),
);

/**
 * A town with its state, from what a student typed. The state may come with the town ("Boston, MA"),
 * on its own, or be worked out: the well-known town of that name, or the only state that has one.
 * A state alone ("Texas") comes back with no city. { city, state, many }: `many` when several states
 * have a town of that name and we can't tell which.
 */
export function townState(cityRaw, stateRaw = '') {
  let city = String(cityRaw || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  let state = stateCode(stateRaw);
  if (/^[a-z ,.'-]+$/.test(city)) city = city.replace(/\b[a-z]/g, (c) => c.toUpperCase()); // "boston" → "Boston"
  if (!state && /^new york( city)?$/i.test(city)) return { city: 'New York', state: 'NY', many: false };
  if (!state && stateCode(city)) return { city: '', state: stateCode(city), many: false };
  // "Boston, MA", "Buffalo NY", "Ann Arbor Michigan": the last one to three words may be the state.
  const words = city.split(/,\s*|\s+/);
  for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
    const st = stateCode(words.slice(-n).join(' '));
    if (!st) continue;
    city = words.slice(0, -n).join(' ');
    state = state || st;
    break;
  }
  if (state || !city) return { city, state, many: false };
  const key = city.toLowerCase();
  if (ALIASES[key]) return { city: ALIASES[key][0], state: ALIASES[key][1], many: false };
  const name = CITY_FIX[key] || key;
  if (WELL_KNOWN[name]) return { city, state: WELL_KNOWN[name], many: false };
  const hits = Object.keys(table()).filter((st) => table()[st][name]);
  return { city, state: hits.length === 1 ? hits[0] : '', many: hits.length > 1 };
}

export function coordinates(city, state) {
  const st = stateCode(state);
  if (!city || !st) return null;
  const key = city.trim().toLowerCase();
  return table()[st]?.[CITY_FIX[key] || key] || null;
}

export function distanceMiles(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

const NON_US = /\b(canada|toronto|vancouver|montreal|ontario|united kingdom|uk|london|dublin|ireland|germany|berlin|munich|france|paris|india|bangalore|bengaluru|hyderabad|singapore|japan|tokyo|australia|sydney|brazil|mexico|netherlands|amsterdam|spain|poland|israel|tel aviv|china|hong kong|korea|seoul|switzerland|zurich|sweden|stockholm|emea|apac|latam|europe)\b/i;

/**
 * Parse a location string such as "Boston, MA; New York, NY", "Remote - US",
 * "San Francisco, California, United States" or "NYC".
 * @returns {{ places: {city: string, state: string}[], remote: boolean, nonUs: boolean }}
 */
export function parseLocation(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  const places = [];
  const remote = /\b(remote|anywhere|distributed|work from home|wfh)\b/i.test(text);
  // Lower-case "or"/"and" only, so the Oregon code "OR" is never a separator.
  for (let part of text.split(/\s*(?:;|\||\/|•)\s*|\s+(?:or|and)\s+/)) {
    part = part
      .replace(/\b(remote|hybrid|on-?site|in-?office|office)\b/gi, '')
      .replace(/\b(united states( of america)?|usa|u\.s\.a?\.?|us)\b/gi, '')
      .replace(/[()]/g, ' ')
      .replace(/^[\s,\-–:]+|[\s,\-–:]+$/g, '')
      .trim();
    if (!part) continue;
    const alias = ALIASES[part.toLowerCase()];
    if (alias) {
      places.push({ city: alias[0], state: alias[1] });
      continue;
    }
    const bits = part.split(',').map((s) => s.trim()).filter(Boolean);
    if (bits.length >= 2) {
      const st = stateCode(bits[1]);
      if (st) {
        const cityAlias = ALIASES[bits[0].toLowerCase()];
        places.push(cityAlias ? { city: cityAlias[0], state: cityAlias[1] } : { city: bits[0], state: st });
        continue;
      }
    }
    const major = MAJOR[part.toLowerCase()];
    if (major) {
      places.push({ city: part.replace(/\b\w/g, (c) => c.toUpperCase()), state: major });
      continue;
    }
    // A bare state ("California") or "City ST" without a comma.
    const bare = stateCode(part);
    if (bare) {
      places.push({ city: '', state: bare });
      continue;
    }
    const m = part.match(/^(.+?)\s+([A-Z]{2})$/);
    if (m && STATES[m[2]]) places.push({ city: m[1].trim(), state: m[2] });
  }
  const unique = [];
  for (const p of places)
    if (!unique.some((u) => u.city.toLowerCase() === p.city.toLowerCase() && u.state === p.state)) unique.push(p);
  return { places: unique, remote, nonUs: !unique.length && NON_US.test(text) };
}

// "Boston University" and "Texas Instruments" are names, not places to search around.
const NAMED = /^\s*(university|college|state|tech|institute|scientific|dynamics|consulting|instruments|children|times|post|medical)\b/;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const known = [
  ...Object.entries(ALIASES).map(([k, [city, st]]) => [k, city, st]),
  ...Object.entries(MAJOR).map(([k, st]) => [k, k.replace(/\b\w/g, (c) => c.toUpperCase()), st]),
  ...Object.entries(BY_NAME).filter(([k]) => !MAJOR[k]).map(([k, st]) => [k, '', st]),
].sort((a, b) => b[0].length - a[0].length);

/**
 * Find a US place inside a search phrase ("marketing internships nyc", "in hanover, nh").
 * @returns {{ city: string, state: string, rest: string }} state as a full name; rest is the phrase without it
 */
export function findPlace(phrase) {
  const text = String(phrase || '').toLowerCase();
  const cut = (m) => `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
  const wa = text.match(/\b(?:(?:in|near|around) )?washington state\b/);
  if (wa) return { city: '', state: 'Washington', rest: cut(wa) };
  // "in <city>, <state>": any city in the table.
  for (const m of text.matchAll(/\b(?:in|near|around|at) ([a-z.' -]{2,40}?),? ([a-z]{2}|[a-z]+(?: [a-z]+)?)(?=[\s,]|$)/g)) {
    const st = stateCode(m[2]);
    if (st && coordinates(m[1], st)) return { city: m[1].trim().replace(/\b[a-z]/g, (c) => c.toUpperCase()), state: stateName(st), rest: cut(m) };
  }
  // The same at the end without "in": "supply chain internships charlotte nc".
  const tail = text.trim().split(/,? +/);
  const tailState = stateCode(tail.at(-1));
  for (let n = 3; tailState && n >= 1; n--) {
    const city = tail.slice(-1 - n, -1).join(' ');
    if (tail.length > n && coordinates(city, tailState))
      return { city: city.replace(/\b[a-z]/g, (c) => c.toUpperCase()), state: stateName(tailState), rest: tail.slice(0, -1 - n).join(' ') };
  }
  // Well-known cities, nicknames and states, with or without "in".
  for (const [name, city, st] of known) {
    const lead = name.length <= 2 ? '(?:in|near|around) ' : '(?:(?:in|near|around) )?';
    const m = text.match(new RegExp(`(?<![a-z])${lead}${escapeRe(name)}(?:,? (?:${st}|${STATES[st]})(?![a-z]))?(?![a-z])`, 'i'));
    if (m && !NAMED.test(text.slice(m.index + m[0].length))) return { city, state: stateName(st), rest: cut(m) };
  }
  return { city: '', state: '', rest: text };
}
