// Search the nightly internship catalog (data/internships.json). Free and fast:
// no provider calls, just filtering in memory.
import { coordinates, distanceMiles, stateCode, stateName } from './locations.mjs';
import { matchGrade } from './match.mjs';
import { createDataset } from './datasets.mjs';
import { SPOKEN, inEngineering } from './fields.mjs';
const STOP = new Set(
  'a an and any for in of on or the to with intern interns internship internships program programs job jobs role roles opportunity opportunities student students summer fall spring winter paid remote'.split(
    ' ',
  ),
);
const DEFAULT_RADIUS = 30;
// Below this many exact matches, related roles are added after them.
const FEW = 10;
// Words too general to count on their own: "civil engineering" isn't a match for every engineering role.
const GENERAL = /^(engineer|engineering|science|sciences|scientist|management|manager|analyst|assistant|technology|studies|research)$/;

const words = (s) =>
  String(s || '')
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w.length >= 2 && !STOP.has(w) && !/^20\d\d$/.test(w));

/** One test per idea in the search: a known field ("computer science"), or a word at the start of a word. */
function ideas(q) {
  let rest = ` ${String(q || '').toLowerCase()} `;
  const out = [];
  for (const [said, belongs, atEmployer] of SPOKEN) {
    let literal = '';
    rest = rest.replace(said, (m) => ((literal ||= m), ' '));
    if (!literal) continue;
    // The student's own word ("political", "environment") puts a title above others in the same field.
    const own = words(literal).filter((w) => w.length > 3 && !GENERAL.test(w)).map((w) => (w.length > 7 ? w.slice(0, -2) : w));
    out.push({ literal, belongs, atEmployer, own, field: true });
  }
  for (const w of words(rest)) {
    // "nursing" also finds "nurse"; three letters or fewer must be the whole word, so "med" isn't "media".
    const stem = w.length > 6 ? w.replace(/(ings?|ers?|s)$/, '') : w;
    const re = new RegExp(`(?<![a-z0-9])${stem.replace(/[+]/g, '\\+')}${w.length <= 3 ? '(?![a-z0-9])' : ''}`, 'i');
    const engineering = /^engineer(ing)?$/.test(w);
    out.push({ literal: w, belongs: (t) => re.test(t) || (engineering && inEngineering(t)), general: GENERAL.test(w) });
  }
  return out;
}

function placeText(places, remote) {
  const named = places.map((p) => (p.city ? `${p.city}, ${p.state}` : stateName(p.state) || p.state));
  let text = named.slice(0, 2).join('; ');
  if (named.length > 2) text += `; and ${named.length - 2} more`;
  if (remote) text = text ? `${text}, or remote` : 'Remote';
  return text;
}

export function toResult(job, generatedAt, distance) {
  const where = placeText(job.places, job.remote);
  const seen = generatedAt ? new Date(generatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : 'recently';
  return {
    id: job.id,
    title: job.title,
    url: job.url,
    host: job.company,
    company: job.company,
    group: 'listings',
    kind: 'Internship',
    status: 'live_posting',
    officialHint: true,
    sourceType: 'Employer job board',
    snippet: [
      `${job.company}${where ? `, ${where}` : ''}.`,
      job.team ? `Team: ${job.team}.` : '',
      typeof distance === 'number'
        ? distance < 2
          ? 'Under 2 miles from the place you picked.'
          : `About ${Math.round(distance)} miles from the place you picked.`
        : '',
    ]
      .filter(Boolean)
      .join(' '),
    evidence: `Listed on ${job.company}’s job board when we last checked (${seen}).`,
    deadlineEvidence: '',
    fundingEvidence: '',
    eligibilityEvidence: '',
    season: job.season || '',
    postedAt: job.postedAt || '',
    foundAt: generatedAt || '',
    distance: typeof distance === 'number' ? Math.round(distance) : null,
    remote: !!job.remote,
    location: where || '',
  };
}

/**
 * @param {object} catalog { generatedAt, jobs }
 * @param {object} p { q, city, state, radius, remote, season, limit }
 */
// Roles only for graduate students; hidden from undergraduates who say so.
export const GRAD_ONLY = /\b(ph\.?\s?d|doctoral|mba|master'?s|graduate student|grad student|law student|j\.?d\.? candidate|md student|postdoc)/i;

/** A title an undergraduate could apply to ("BS/MS" and "Undergrad" stay). */
export const undergradTitle = (title) => !GRAD_ONLY.test(title) && (!/\b(MS|PhD|graduate)\b/i.test(title) || /\b(BS|UG|undergrad\w*)\b/i.test(title));

export function searchCatalog(catalog, p = {}) {
  const terms = ideas(p.q);
  const specific = terms.some((t) => !t.general);
  const found = find(catalog, p, terms, specific);
  if (!specific || !terms.some((t) => t.general) || found.total >= FEW) return found;
  // Few or none in exactly that field: the general word ("engineering") adds related roles, listed
  // after the exact ones. One exact match used to hide twenty related ones.
  const related = find(catalog, p, terms, false);
  if (!found.total) return related;
  const have = new Set(found.results.map((r) => r.id));
  const extra = related.results.filter((r) => !have.has(r.id));
  const limit = Math.min(Number(p.limit) || 60, 200);
  return { total: found.total + extra.length, results: [...found.results, ...extra].slice(0, limit) };
}

function find(catalog, p, terms, specific) {
  const jobs = Array.isArray(catalog?.jobs) ? catalog.jobs : [];
  const st = stateCode(p.state);
  const origin = p.city ? coordinates(p.city, st) : null;
  const radius = origin ? Number(p.radius) || DEFAULT_RADIUS : 0;
  const seasonWord = String(p.season || '').toLowerCase().match(/summer|fall|spring|winter/)?.[0] || '';
  const seasonYear = String(p.season || '').match(/20\d\d/)?.[0] || '';
  const wantsPlace = !!(st || origin);

  const out = [];
  const undergrad = /^(high school|undergraduate|first-year|sophomore|junior|senior)$/i.test(String(p.level || '').trim());
  for (const job of jobs) {
    if (undergrad && !undergradTitle(job.title)) continue;
    // Topic
    let score = 0;
    let match = null;
    if (terms.length) {
      const title = job.title.toLowerCase();
      let hits = 0;
      let inTitle = 0;
      let counts = !specific;
      for (const t of terms) {
        const named = t.belongs(job.title);
        // A company called “Something AI” doesn't make its every role an AI role, so fields skip the name.
        if (!named && !t.belongs(job.team || '') && !t.atEmployer?.(job.title, job.company || '') && (t.field || !t.belongs(job.company || ''))) continue;
        score += named ? 3 : 2;
        if (named && t.own?.some((w) => title.includes(w))) score += 1;
        hits++;
        if (named && title.includes(t.literal)) inTitle++;
        if (!t.general) counts = true;
      }
      if (!score || !counts) continue;
      match = matchGrade(terms.length, hits, inTitle);
    }
    // Season: drop only clear mismatches; unknown seasons stay.
    if (seasonWord && job.season) {
      const js = job.season.toLowerCase();
      // Companies call a January start "winter" or "spring".
      if (!js.includes(seasonWord) && !(/spring|winter/.test(seasonWord) && /spring|winter/.test(js))) continue;
      if (seasonYear && /20\d\d/.test(js) && !js.includes(seasonYear)) continue;
      score += 1; // says the season, so it goes above postings that don't
    }
    // Place
    let distance = null;
    let placeMatch = !wantsPlace;
    if (wantsPlace) {
      for (const pl of job.places || []) {
        if (origin) {
          const c = coordinates(pl.city, pl.state);
          if (c) {
            const d = distanceMiles(origin, c);
            if (d <= radius && (distance === null || d < distance)) {
              distance = d;
              placeMatch = true;
            }
            continue;
          }
          // City unknown to us: same state is the best we can say.
          if (pl.state === st) placeMatch = true;
        } else if (pl.state === st) {
          placeMatch = true;
        }
      }
      if (!placeMatch && p.remote && job.remote) placeMatch = true;
      if (!placeMatch) continue;
    } else if (p.remote && !job.remote) {
      continue;
    }
    out.push({ job, score, distance, match });
  }
  out.sort(
    (a, b) =>
      b.score - a.score ||
      (a.distance ?? 9999) - (b.distance ?? 9999) ||
      (b.job.postedAt || '').localeCompare(a.job.postedAt || ''),
  );
  const limit = Math.min(Number(p.limit) || 60, 200);
  return {
    total: out.length,
    results: out.slice(0, limit).map(({ job, distance, match }) => {
      const r = toResult(job, catalog.generatedAt, distance ?? undefined);
      return match ? { ...r, match } : r;
    }),
  };
}

/** The internship catalog, refreshed from the data branch when remoteBase is set. */
export function createCatalog({ file, remoteBase = '', fetchImpl } = {}) {
  const dataset = createDataset({
    name: 'internships.json',
    ...(file ? { file } : {}),
    remoteBase,
    ...(fetchImpl ? { fetchImpl } : {}),
    validate: (d) => Array.isArray(d?.jobs),
    empty: { generatedAt: '', jobs: [] },
  });
  return {
    /** The whole dataset, for pages rendered on the server (lib/seo.mjs). */
    all: () => dataset.get(),
    async search(p) {
      const catalog = await dataset.get();
      return { ...searchCatalog(catalog, p), generatedAt: catalog.generatedAt || null, size: catalog.jobs.length };
    },
    async info() {
      const catalog = await dataset.get();
      return { size: catalog.jobs.length, generatedAt: catalog.generatedAt || null };
    },
  };
}
