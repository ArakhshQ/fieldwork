// Reads a whole search phrase, the way people type it into Google: "computer science internships in
// boston summer 2027 for undergrads" is a topic, a place, a season and a level, not eight keywords.
import { findPlace } from './locations.mjs';

const LEVELS = [
  [/\b(high ?school(ers?| students?| juniors?| seniors?| freshm[ae]n)?)\b/g, 'High school'],
  [/\b(freshm[ae]n|first[- ]years?)( (in|college)( college)?)?( students?)?\b/g, 'First-year'],
  [/\bsophomores?( in college)?\b/g, 'Sophomore'],
  [/\b(ph\.?d\.?|doctoral)( students?| candidates?)?\b/g, 'PhD'],
  [/\b(master'?s|graduate students?|grad students?|grad school)( students?)?\b/g, 'Master’s'],
  [/\b(recent|new) grad(uate)?s?\b/g, 'Recent graduate'],
  // Only with "students" or "in": "Boston College" is a name.
  [/\b(under-?grad(uate)?s?( (students?|majors?))?|(community )?(college|university) (students?|kids|juniors?|seniors?)|(for|in) college|bachelor'?s?)\b/g, 'Undergraduate'],
];
// Words that say "I'm searching", not what for.
const FILLER =
  /\b(i|i[’']m|im|am|a|an|the|me|my|we|is|are|do|to|and|or|on|in|at|of|for|with|from|near|nearby|around|about|that|which|want|need|looking|look|find|finding|search|get|apply|best|top|good|list|open|available|current|now|local|paid|unpaid|majors?|students?|jobs?|roles?|positions?|opportunit(y|ies)|programs?|internships?|interns?|co-?ops?|reddit|github)\b/g;

// The month (0 = January) from which a bare season name means next year's.
const ROLLS = { spring: 3, summer: 8, autumn: 9, fall: 9, winter: 2 };

function readSeason(text, now) {
  const m = text.match(/\b(spring|summer|fall|autumn|winter)(?: of)?(?: (20\d\d))?\b|\b(20\d\d) (spring|summer|fall|autumn|winter)\b/);
  if (!m) return { season: '', text };
  const name = m[1] || m[4];
  const d = new Date(now);
  const next = d.getUTCFullYear() + (d.getUTCMonth() >= ROLLS[name] ? 1 : 0);
  const year = Number(m[2] || m[3]) || next;
  const label = name === 'autumn' ? 'Fall' : name[0].toUpperCase() + name.slice(1);
  // A season that has passed ("summer 2025") would hide everything, so it's dropped.
  return { season: year >= next ? `${label} ${year}` : '', text: text.replace(m[0], ' ') };
}

/** @returns {{ q: string, level: string, season: string, city: string, state: string, remote: boolean }} */
export function readPhrase(input, now = Date.now()) {
  let text = String(input || '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
  let level = '';
  const s = readSeason(text, now);
  text = s.text.replace(/\b20\d\d\b/g, ' ');
  for (const [pattern, name] of LEVELS) {
    const without = text.replace(pattern, ' ');
    if (without !== text) (level ||= name), (text = without);
  }
  const place = findPlace(text);
  text = place.rest;
  let remote = false;
  text = text.replace(/\b(remote(?! sens)|virtual(?! reality)|online|work from home|wfh)\b/g, () => ((remote = true), ' '));
  const q = text.replace(FILLER, ' ').replace(/[,;:?!.]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,-]+|[\s,-]+$/g, '');
  return { q, level, season: s.season, city: place.city, state: place.state, remote };
}

/** Fill in whatever the student didn't already pick, from the words they typed. */
export function withPhrase(p, now) {
  const r = readPhrase(p.q, now);
  const noPlace = !p.city && !p.state;
  const out = {
    ...p,
    q: r.q,
    level: r.level || p.level,
    season: p.season || r.season,
    remote: p.remote || r.remote,
    ...(noPlace ? { city: r.city, state: r.state } : {}),
  };
  const understood = { season: p.season ? '' : r.season, remote: !p.remote && r.remote, city: noPlace ? r.city : '', state: noPlace ? r.state : '' };
  return { query: out, understood };
}
