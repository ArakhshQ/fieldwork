// Public pages for people arriving from a search engine: live internship lists, summer research
// programs and guides. Rendered on the server (no JavaScript needed to read them) from the same
// catalogs the app searches, so they stay current without anyone editing them.
//
// Rules: every page must be useful on its own and show something the others don't. No city pages
// that only swap the name, no invented openings or numbers, and a list page with too few real
// entries is left out of the sitemap and marked noindex until it has enough.
import { readFile } from 'node:fs/promises';
import { project } from '../public/js/geo.js';
import * as field from './fields.mjs';
import { undergradTitle } from './internships.mjs';
import { coordinates, stateName } from './locations.mjs';
import { programResult } from './research.mjs';
import { GUIDES } from './seo-guides.mjs';

export const MIN_ENTRIES = 8;
/** Pages that come from the research catalog (the rest come from the internship catalog). */
const RESEARCH_PATH = new RegExp('^/(reu|summer-research|programs/)');
const SITE = 'Internium';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** JSON for a <script type="application/ld+json"> block; "<" can't close the tag early. */
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const httpUrl = (u) => {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch {
    return '';
  }
};
const day = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.valueOf()) ? '' : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};
const isoDay = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.valueOf()) ? '' : d.toISOString().slice(0, 10);
};

/** The summer students are applying for now: from September on, it's next year's. */
export function targetSummer(now) {
  const d = new Date(now);
  return d.getUTCMonth() >= 8 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
}

// ---- Cleaning up names from grant records ------------------------------------------------------

export function cleanSchool(name) {
  let s = String(name || '').trim();
  if (s.includes('--')) s = s.split('--').pop();
  s = s
    .replace(/^(The )?(Trustees|Regents) of (the )?/i, '')
    .replace(/,? Inc\.?$/i, '')
    .replace(/ Board of Trustees$/i, '')
    .replace(/ (Research (Foundation|Corporation)|Center for Research|Main Campus|Norman Campus)$/i, '')
    .replace(/^Cal Poly Pomona Foundation$/, 'Cal Poly Pomona')
    .replace(/^Chico State Enterprises$/, 'California State University, Chico')
    .replace(/^The University Corporation, Northridge$/, 'California State University, Northridge')
    .replace(/^University Corporation at Monterey Bay$/, 'California State University, Monterey Bay')
    .replace(/^University Enterprises Corporation at CSUSB$/, 'California State University, San Bernardino')
    .replace(/^Northwestern University at Chicago$/, 'Northwestern University')
    .replace(/^William Marsh Rice/, 'Rice')
    .replace(/^Georgia Tech$/, 'Georgia Institute of Technology')
    .replace(/^(Univ) /, 'University ')
    .replace(/\bUniv\b/g, 'University')
    .replace(/\bInst\b/g, 'Institute')
    .replace(/\bTech$/, 'Technology')
    .replace(/\bHlth\b/g, 'Health')
    .replace(/\bHosp\b/g, 'Hospital')
    .replace(/\bMed Ctr\b/g, 'Medical Center')
    .replace(/\bCtr\b/g, 'Center')
    .replace(/\bScis?\b/g, 'Sciences')
    .replace(/\bCan Center\b/g, 'Cancer Center')
    .replace(/\bA&m\b/g, 'A&M')
    .trim();
  if (/, the$/i.test(s)) s = `The ${s.replace(/, the$/i, '')}`;
  return s;
}

export function cleanProgram(title) {
  const s = String(title || '')
    .replace(/^\s*\/RET Site:?\s*/i, '')
    .replace(/^s:\s+/, '')
    .replace(/^[\s,:;./-]+/, '')
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '')
    .trim()
    .replace(/^in\s+/, 'Research in ');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

// ---- Which entries belong on which page ----------------------------------------------------------

export const INTERNSHIP_FIELDS = {
  'computer-science': {
    name: 'computer science',
    label: 'Computer science and software',
    test: field.inComputerScience,
    intro: 'Software engineering, security and infrastructure roles for undergraduates, straight from company job boards.',
    tips: [
      'Apply in the first week or two after a role is posted. Many software teams review applications as they arrive, and popular roles can close early.',
      'One finished project with a working link and a short README says more than a list of languages. Put it above your coursework.',
      'First- and second-year students: look for titles without “PhD” or “MS”, and read the graduation-year line before you spend time on the form.',
    ],
  },
  engineering: {
    name: 'engineering',
    label: 'Engineering and hardware',
    test: field.inEngineering,
    intro: 'Mechanical, electrical, aerospace, robotics and manufacturing internships and co-ops, straight from company job boards.',
    tips: [
      'Show something you built. A photo and two lines on what broke and how you fixed it work well for team projects, race cars, rockets and shop work.',
      'Check the citizenship line first. Many aerospace and defense roles are limited to US persons by export rules.',
      'Ask about co-ops too. A spring or fall co-op usually gets fewer applicants than the same team’s summer internship.',
    ],
  },
  'data-science-ai': {
    name: 'data science and AI',
    label: 'Data science and AI',
    test: field.inData,
    intro: 'Data science, analytics and machine learning internships that don’t ask for a PhD in the title.',
    tips: [
      'Read the degree line closely. Many machine learning roles want graduate students, while data analyst and analytics roles often take undergraduates.',
      'Lead with a question you answered using real data, what you found, and how sure you are.',
      'Research labs need the same skills. A semester of data work for a professor is real experience, and it’s often easier to get first.',
    ],
  },
  finance: {
    name: 'finance',
    label: 'Finance and accounting',
    test: field.inFinance,
    intro: 'Corporate finance, accounting, trading and quantitative internships, straight from company job boards.',
    tips: [
      'Start early. Large banks and trading firms often open summer roles many months ahead, and company finance teams tend to post later.',
      'Local credit unions, accounting firms and city budget offices hire students too, and rarely post on the big sites. Ask them directly.',
      'For accounting roles, name the courses you’ve finished and the spreadsheet work you’ve done. For trading roles, expect mental math and probability.',
    ],
  },
  'business-marketing': {
    name: 'business and marketing',
    label: 'Business, marketing and operations',
    test: field.inBusiness,
    intro: 'Marketing, sales, operations, people and strategy internships, straight from company job boards.',
    tips: [
      'Bring proof, even small: a club account you grew, an event you filled, an email people opened. Give the number and what you did.',
      'Small local companies are a strong first step in marketing because interns there do real work from the first week.',
      'Rewrite your résumé’s top three lines for each role. “Operations” and “brand” teams look for different things.',
    ],
  },
  design: {
    name: 'design',
    label: 'Design',
    test: field.inDesign,
    intro: 'Product, UX, brand and industrial design internships, straight from company job boards.',
    tips: [
      'Two or three projects explained well beat ten screenshots. Show the problem, what you tried, and why you chose the final version.',
      'Put the portfolio link at the very top of your résumé and check it works in a private window.',
      'No client work yet? Redesign something on campus and test it with five real people.',
    ],
  },
};

// Narrower pages for phrases students type in full ("mechanical engineering internships"). Each needs
// its own advice and enough real openings; with fewer than MIN_ENTRIES it leaves search by itself.
const SPECIALTIES = {
  'electrical-engineering': {
    name: 'electrical engineering',
    label: 'Electrical engineering',
    test: field.inElectrical,
    intro: 'Electrical, hardware, firmware, FPGA and radio roles, straight from company job boards.',
    tips: [
      'Say which tools you’ve really used: the schematic or layout software, the oscilloscope, the microcontroller. Teams search résumés for them.',
      'A board you designed, even a simple one that needed a second version, is the best thing to talk about in an interview.',
      'Look at titles with “hardware”, “firmware”, “avionics” and “test”. Many electrical roles never use the word electrical.',
    ],
  },
  'mechanical-engineering': {
    name: 'mechanical engineering',
    label: 'Mechanical engineering',
    test: field.inMechanical,
    intro: 'Mechanical, manufacturing, thermal, materials and CAD roles, straight from company job boards.',
    tips: [
      'Bring drawings. One part you designed, made and measured shows more than a list of CAD programs.',
      'Manufacturing and test roles get fewer applicants than design roles and teach you how parts are really made.',
      'Local machine shops, HVAC firms and factories take students too, and rarely post online. Call and ask for the engineering manager.',
    ],
  },
  aerospace: {
    name: 'aerospace',
    label: 'Aerospace',
    test: field.inAerospace,
    intro: 'Avionics, propulsion, flight test, flight software and satellite roles, straight from company job boards.',
    tips: [
      'Check the citizenship line before anything else. Many aerospace employers may only hire US citizens or permanent residents for this work.',
      'Rocketry, drone and design-build-fly teams count as experience. Say what you owned, not just that you were on the team.',
      'NASA runs its own internships with separate deadlines, so look there as well as at companies.',
    ],
  },
  marketing: {
    name: 'marketing',
    label: 'Marketing',
    test: field.inMarketing,
    intro: 'Brand, social media, content and communications roles, straight from company job boards.',
    tips: [
      'Link to work people can see: a campaign, a newsletter, an account you ran. Add one number that changed because of you.',
      'Write the application like a piece of marketing. A clear, short cover letter is your first sample.',
      'Campus offices, local shops and nonprofits need this help all year, so you can build samples before summer.',
    ],
  },
};

export const REU_FIELDS = {
  biology: {
    name: 'biology',
    label: 'Biology',
    re: /biolog|ecolog|genom|genetic|plant scien|microb|cellular|marine|biochem|biophys|biodivers|evolutionary/gi,
    intro: 'Cell and molecular biology, genetics, plant science, ecology and marine biology.',
    note: 'Biology sites range from lab benches to field stations. Check whether the project is indoors or outdoors, and whether housing near the station is included.',
  },
  chemistry: {
    name: 'chemistry',
    label: 'Chemistry and materials',
    re: /chemi|materials?\b|polymer|nano|synthesis|catal/gi,
    intro: 'Organic, physical and analytical chemistry, materials science and nanoscience.',
    note: 'Most chemistry sites expect general chemistry with lab. If you’ve finished organic, say so near the top of your statement, since it opens more projects.',
  },
  'physics-astronomy': {
    name: 'physics and astronomy',
    label: 'Physics and astronomy',
    re: /physic|astro|optic|photonic|quantum|telescope|cosmic/gi,
    intro: 'Astronomy, astrophysics, optics, quantum science and condensed matter.',
    note: 'A bit of Python goes a long way here. Many summer physics and astronomy projects are data analysis, so mention any coding you’ve done, even for a class.',
  },
  'computer-science': {
    name: 'computer science',
    label: 'Computer science and AI',
    re: /comput|software|cyber|artificial intelligence|machine learning|data scien|robot|network|human-cent|virtual reality/gi,
    intro: 'Artificial intelligence, cybersecurity, robotics, data science and human-computer interaction.',
    note: 'REU sites are open to students who haven’t done research before. If big tech internships aren’t replying yet, this is a paid way to build real experience.',
  },
  engineering: {
    name: 'engineering',
    label: 'Engineering',
    re: /engineer|manufactur|aerospace|infrastructure|transport|energy|bioengineer|mechanic|propuls|hydrogen/gi,
    intro: 'Biomedical, civil, mechanical, aerospace, energy and manufacturing research.',
    note: 'Engineering sites often pair you with one faculty mentor. Name the project you want and one skill you’d bring to it.',
  },
  'environmental-science': {
    name: 'environmental science',
    label: 'Environment, earth and ocean',
    re: /environment|climate|ocean|atmospher|geolog|earth|water|coastal|marine|sustainab|weather|conservation|geoscien/gi,
    intro: 'Climate, oceans, weather, geology, water and conservation.',
    note: 'Expect fieldwork at many of these sites. Read what gear, travel and physical work are involved before you apply.',
  },
  'psychology-neuroscience': {
    name: 'psychology and neuroscience',
    label: 'Psychology, brain and social science',
    re: /psycholog|neuro|brain|cognit|behavior(al)? scien|human behavior|social scien|sociolog|linguist|anthropolog|crime|youth|bilingual/gi,
    intro: 'Psychology, neuroscience, language, behavior and social science.',
    note: 'There are fewer of these sites than in the lab sciences, so also apply to labs at your own school and to hospital programs.',
  },
  math: {
    name: 'math',
    label: 'Math and statistics',
    re: /mathemat|statistic|combinator|algebra|topolog|number theory|data scien/gi,
    intro: 'Pure and applied mathematics, statistics and modeling.',
    note: 'Math sites look hard at coursework and letters. Ask a professor who has seen your proofs or problem sets, and ask at least three weeks ahead.',
  },
  // Narrower subjects students type by name ("neuroscience reu", "astronomy reu"). Each is a real
  // slice of the list with its own advice; one with too few programs leaves search by itself.
  neuroscience: {
    narrow: true,
    name: 'neuroscience',
    label: 'Neuroscience',
    re: /neuro|brain|cognit/gi,
    intro: 'Brain and behavior, cognitive science, neural engineering and computational neuroscience.',
    note: 'Neuroscience sites sit in biology, psychology and engineering departments, and each expects different coursework. Read the project list before you write your statement, and name the one or two labs you’d choose.',
  },
  astronomy: {
    narrow: true,
    name: 'astronomy',
    label: 'Astronomy and astrophysics',
    re: /astro|telescope|cosmic|galax|planetar|observator/gi,
    intro: 'Observational astronomy, astrophysics, planetary science and instrumentation.',
    note: 'Most astronomy projects are data analysis in Python. A class project where you plotted or fit real data is worth describing, even if it wasn’t astronomy.',
  },
  'marine-biology': {
    narrow: true,
    name: 'marine biology and ocean science',
    label: 'Marine biology and ocean science',
    re: /marine|ocean|coastal|estuar|aquatic|fisher|coral|sea grant/gi,
    intro: 'Marine biology, oceanography, coastal ecology and fisheries, often at field stations and marine labs.',
    note: 'Many of these sites are at marine stations away from the main campus. Check housing, whether you need to swim or work on boats, and how you’d get there.',
  },
  'materials-science': {
    narrow: true,
    name: 'materials science',
    label: 'Materials science and nanotechnology',
    re: /materials?\b|polymer|nano|semiconduct|composite/gi,
    intro: 'Materials science and engineering, polymers, semiconductors and nanotechnology.',
    note: 'Materials sites take students from chemistry, physics and several kinds of engineering. Say which you are and which lab courses you’ve finished, since projects are matched on that.',
  },
  'data-science': {
    narrow: true,
    name: 'data science',
    label: 'Data science and machine learning',
    re: /data scien|machine learning|artificial intelligence|big data|data-driven|data analytic/gi,
    intro: 'Data science, machine learning and artificial intelligence applied to science, health and society.',
    note: 'Say which language you’ve really used and link to one piece of work, even a class notebook. Sites want to know you can start on day one.',
  },
  'biomedical-engineering': {
    narrow: true,
    name: 'biomedical engineering',
    label: 'Biomedical engineering',
    re: /biomedical|bioengineer|biomaterial|tissue engineer|medical device|biomechanic|bioimaging/gi,
    intro: 'Biomaterials, tissue engineering, medical devices, imaging and biomechanics.',
    note: 'These sites take both engineering and life-science majors. If you’re pre-med, say what you want from the research itself, not only that it helps an application.',
  },
  ecology: {
    narrow: true,
    name: 'ecology',
    label: 'Ecology and evolution',
    re: /ecolog|ecosystem|biodivers|conservation|evolution|field station|wildlife/gi,
    intro: 'Ecology, evolution, conservation and biodiversity, much of it outdoors.',
    note: 'Expect long days outside at many of these sites. Mention any fieldwork, hiking, farming or outdoor job you’ve done: it tells them you know what you’re signing up for.',
  },
  geology: {
    narrow: true,
    name: 'geology and earth science',
    label: 'Geology and earth science',
    re: /geolog|geoscien|earth scien|seismo|volcan|geophys|hydrolog|paleo|geochem/gi,
    intro: 'Geology, geophysics, hydrology, paleontology and earth systems.',
    note: 'Many earth science sites include a field trip or camp. Check the dates you must be away, what gear is provided and whether travel to the field is covered.',
  },
  biochemistry: {
    narrow: true,
    name: 'biochemistry',
    label: 'Biochemistry and molecular biology',
    re: /biochem|molecular bio|protein|biophys|structural biolog|chemical biolog/gi,
    intro: 'Biochemistry, molecular and structural biology, biophysics and chemical biology.',
    note: 'List the lab techniques you’ve done yourself, even in a teaching lab: pipetting, gels, PCR, cell culture. Don’t list ones you only watched.',
  },
  'chemical-engineering': {
    narrow: true,
    name: 'chemical engineering',
    label: 'Chemical engineering',
    re: /chemical engineer|catal|process engineer|reaction engineer|separations|electrochem/gi,
    intro: 'Catalysis, reaction engineering, electrochemistry, polymers and energy.',
    note: 'Chemical engineering projects sit between chemistry and engineering. Tell them how far you are in the core sequence (material balances, thermodynamics, transport), because projects are matched on it.',
  },
  robotics: {
    narrow: true,
    name: 'robotics',
    label: 'Robotics and autonomous systems',
    re: /robot|autonomous|mechatron|drone|unmanned/gi,
    intro: 'Robotics, autonomous vehicles, drones and human-robot interaction.',
    note: 'Robotics sites take computer science, electrical and mechanical students. A club robot or a personal build counts: say what you built and what failed first.',
  },
};
/** The broad fields: every program is filed under the first of these it matches. */
const BROAD_FIELDS = Object.entries(REU_FIELDS).filter(([, f]) => !f.narrow);

// What NIH-funded programs study, in the words students search with. A program is filed under the first it matches.
const HEALTH_AREAS = [
  ['cancer', 'Cancer', /cancer|oncolog|tumor/gi],
  ['brain', 'Neuroscience, mental health and addiction', /neuro|brain|alzheimer|mental health|psychiatr|addiction|substance use|drug abuse/gi],
  ['heart-lung-blood', 'Heart, lung and blood', /heart|cardio|lung|pulmon|\bblood|vascular|hematolog|sleep/gi],
  ['diabetes-kidney', 'Diabetes, kidney and digestive disease', /diabet|kidney|nephro|urolog|digestive|obesity|nutrition|endocrin/gi],
  ['infection-immunity', 'Infectious disease and immunology', /infect|immun|allerg|virus|viral|microb|vaccin|\bhiv\b/gi],
  ['public-health', 'Public and environmental health', /public health|environmental health|epidemiolog|health disparit|health equity|community health|population health|minority health/gi],
  ['aging', 'Aging', /\baging\b|geriatr|gerontolog/gi],
  ['genetics-data', 'Genetics, genomics and data science', /genom|genetic|bioinformat|data scien|computational|biostatist/gi],
  ['bioengineering', 'Biomedical engineering and imaging', /bioengineer|biomedical engineer|imaging|medical device|biomaterial/gi],
  ['child-health', 'Child health and development', /child|pediatr|development(al)? (biolog|disab)|maternal|reproduct/gi],
  ['eye-ear-dental', 'Vision, hearing and dental research', /\beye\b|vision|ophthalm|hearing|deaf|dental|oral health|craniofacial/gi],
];

/** Does this program belong to a field? A title match counts; otherwise its description must keep mentioning it. */
export function inField(program, re) {
  const count = (s) => (String(s || '').match(re) || []).length;
  return count(program.title) > 0 || count(program.summary) >= 2;
}

function uniqueBy(rows, key) {
  const seen = new Set();
  return rows.filter((r) => {
    const k = key(r);
    return seen.has(k) ? false : seen.add(k);
  });
}

// Some boards leave a posting up for years, and some places outside the US arrive as "Toronto, ON," with state CA.
const MAX_AGE = 365 * 86400000;
const usPlaces = (j) =>
  (j.places || [])
    .filter((p) => p.state && !String(p.city || '').includes(','))
    .map((p) => (p.city && p.city === p.city.toLowerCase() ? { ...p, city: p.city.split(' ').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') } : p));

/**
 * US internships an undergraduate could apply to, newest first, one row per title, company and place.
 * Titles that ask for a graduate degree are left out, and so are legal roles (usually for law students).
 */
export function openInternships(catalog, now = Date.now()) {
  const jobs = (catalog?.jobs || [])
    .filter((j) => j?.title && j.company && httpUrl(j.url))
    .filter((j) => undergradTitle(j.title) && !/\blegal\b/i.test(j.title))
    .filter((j) => !(Date.parse(j.postedAt) < now - MAX_AGE))
    .map((j) => ({ ...j, places: usPlaces(j) }))
    .filter((j) => j.places.length || j.remote);
  jobs.sort((x, y) => String(y.postedAt || '').localeCompare(String(x.postedAt || '')));
  return uniqueBy(jobs, (j) => `${j.title}|${j.company}|${j.places.map((p) => p.city).join()}`.toLowerCase());
}

/** NSF REU programs whose funding on record lasts into the target summer. */
export function reuPrograms(research, year) {
  const rows = (research?.programs || []).filter((r) => r.source === 'nsf-reu' && cleanProgram(r.title) && String(r.end || '') >= `${year}-06-01`);
  return uniqueBy(rows, (r) => `${cleanProgram(r.title)}|${r.institution}`.toLowerCase()).sort((a, b) => cleanSchool(a.institution).localeCompare(cleanSchool(b.institution)));
}

/** NIH-funded education programs that say they're for undergraduates. */
export function healthPrograms(research, year) {
  const rows = (research?.programs || []).filter((r) => r.source === 'nih-r25' && /undergraduate/i.test(`${r.title} ${r.summary}`) && String(r.end || '') >= `${year}-06-01`);
  return uniqueBy(rows, (r) => `${r.title}|${r.institution}`.toLowerCase()).sort((a, b) => cleanSchool(a.institution).localeCompare(cleanSchool(b.institution)));
}

// ---- Pieces of a page ------------------------------------------------------------------------------

const ext = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
const where = (j) => {
  const named = (j.places || []).map((p) => (p.city ? `${p.city}, ${p.state}` : stateName(p.state) || p.state)).filter(Boolean);
  const text = named.slice(0, 2).join('; ') + (named.length > 2 ? `; and ${named.length - 2} more` : '');
  return j.remote ? (text ? `${text}, or remote` : 'Remote') : text;
};
/** "Dec 20": the short date on a row. */
const shortDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.valueOf()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
};
/** Two letters for an employer or host, drawn as a monogram (never a fetched logo). */
export function monogram(name) {
  const words = String(name || '')
    .replace(/^the\s+/i, '')
    .replace(/[^A-Za-z0-9&\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^(of|and|&|at|for|the|inc|llc|co)$/i.test(w));
  if (!words.length) return '';
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}
/** Whole days from now to the end of a deadline's day (UTC), or null without a date. */
const daysLeft = (deadline, now) => (deadline ? Math.ceil((Date.parse(`${deadline}T23:59:59Z`) - now) / 86400000) : null);
const leftText = (n) => (n == null ? '' : n <= 0 ? 'Today' : `${n} ${n === 1 ? 'day' : 'days'}`);
// A row of a list: the whole row is one link (44 px and up), with a monogram or a light at the left.
const jobRow = (j) =>
  `<li><a class="seo-row" href="${esc(httpUrl(j.url))}" target="_blank" rel="noopener"><span class="ds-mono" aria-hidden="true">${esc(monogram(j.company))}</span><span class="seo-row-main"><strong class="seo-row-title">${esc(j.title)}</strong><span class="seo-row-meta">${[j.company, where(j), j.season].filter(Boolean).map(esc).join(' · ')}</span></span>${j.postedAt && shortDay(j.postedAt) ? `<span class="seo-row-end"><span class="seo-vh">Posted </span><time datetime="${esc(isoDay(j.postedAt))}">${esc(shortDay(j.postedAt))}</time></span>` : ''}</a></li>`;
const jobList = (jobs) => `<ol class="seo-list seo-jobs">${jobs.map(jobRow).join('')}</ol>`;
const RECORD_SITE = /^https?:\/\/(www\.)?(nsf\.gov|reporter\.nih\.gov)\//;
const placeOf = (r) => [String(r.city || '').replace('Cold Spg Hbr', 'Cold Spring Harbor'), r.state].filter(Boolean).join(', ');
/** The program's own website, when the record has one (most only link to the grant record). */
const ownSite = (r) => {
  const url = httpUrl(r.site) || httpUrl(r.url);
  return url && !RECORD_SITE.test(url) ? url : '';
};
const slugify = (v) =>
  String(v || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
export const stateSlug = (code) => slugify(stateName(code));
/** A program's own address: the school and name for people, the award number so it never collides. */
export function programPath(r) {
  const no = slugify(String(r?.id || '').split(':').pop());
  if (!no || !cleanProgram(r.title)) return '';
  const words = slugify(`${cleanSchool(r.institution)} ${cleanProgram(r.title)}`);
  return `/programs/${words.length > 70 ? words.slice(0, 70).replace(/-[^-]*$/, '') : words}-${no}`;
}
const programRow = (r) => {
  const own = ownSite(r);
  const page = programPath(r);
  const name = cleanProgram(r.title);
  const href = page || own;
  const meta = [cleanSchool(r.institution), placeOf(r), r.pi ? `Led by ${r.pi}` : ''].filter(Boolean).map(esc).join(' · ');
  const end = r.deadline ? `<span class="seo-row-end is-date"><span class="seo-vh">Apply by </span><time datetime="${esc(r.deadline)}">${esc(shortDay(r.deadline))}</time></span>` : '';
  const inner = `<span class="seo-row-light" aria-hidden="true"></span><span class="seo-row-main"><strong class="seo-row-title">${esc(name)}</strong><span class="seo-row-meta">${meta}</span></span>${end}`;
  return `<li>${href ? `<a class="seo-row" href="${esc(href)}"${page ? '' : ' target="_blank" rel="noopener"'}>${inner}</a>` : `<span class="seo-row">${inner}</span>`}</li>`;
};
const programList = (rows) => `<ol class="seo-list seo-programs">${rows.map(programRow).join('')}</ol>`;
const byState = (rows) => {
  const groups = new Map();
  for (const r of rows) {
    const s = stateName(r.state) || r.state || 'Other';
    groups.set(s, [...(groups.get(s) || []), r]);
  }
  return [...groups].sort((a, b) => a[0].localeCompare(b[0]));
};
const stateDetails = (rows) =>
  `<div class="seo-acc">${byState(rows)
    .map(([s, list]) => `<details class="seo-state" id="in-${slugify(s)}"><summary><span>${esc(s)}</span> <span class="seo-count">${list.length}</span></summary>${programList(list)}</details>`)
    .join('')}</div>`;
/** A quiet panel that points to the next tool. Local Scout panels carry a small radar. */
const cta = ({ title, text, href = '/', button }) =>
  `<aside class="seo-cta${/scout/i.test(button) ? ' is-scout' : ''}"><span class="seo-cta-glyph" aria-hidden="true"><i></i></span><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div><a class="button ghost" href="${esc(href)}">${esc(button)}</a></aside>`;
/** A thin ring, filled to p (0..1); the number or word sits in the middle. Drawn in SVG attributes, so the CSP is happy. */
const ring = (p, cls = '') => {
  const c = 2 * Math.PI * 44;
  const on = Math.max(0, Math.min(1, p)) * c;
  return `<svg class="seo-ring${cls ? ` ${cls}` : ''}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle class="seo-ring-track" cx="50" cy="50" r="44"/>${on > 0 ? `<circle class="seo-ring-fill" cx="50" cy="50" r="44" stroke-dasharray="${on.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/>` : ''}</svg>`;
};
/** Before the lists end: the free résumé check, the one thing every applicant needs whatever they found here. */
const checkBand = (what) =>
  `<aside class="seo-check ds-paper"><div class="seo-check-dial" aria-hidden="true">${ring(0, 'is-empty')}<strong>?</strong></div><div class="seo-check-copy"><p class="ds-eyebrow">Free résumé check</p><h2>Would your résumé get you in?</h2><p>Check it before you apply${what ? ` to ${esc(what)}` : ''}. You get a score and your first fixes in about 30 seconds. Free, no account.</p></div><a class="button" href="/resume-check">Check my résumé free</a></aside>`;
/** Where a phrase opens in the app: Discover, with the words filled in and the search already run. */
export const searchHref = (q, type = 'internship') => `/?${new URLSearchParams({ q, type })}#discover`;
/** The page's own phrase in a search box. Works without JavaScript: the form opens the same address as searchHref. */
const searchBox = ({ q, type = 'internship', placeholder = '' }, id = 'seo-q') =>
  `<form class="seo-search" action="/#discover" method="get" role="search"><div class="ds-search">${icon('search')}<label class="seo-vh" for="${id}">Search ${type === 'research' ? 'research programs' : 'internships'}</label><input id="${id}" name="q" type="search" value="${esc(q)}"${placeholder ? ` placeholder="${esc(placeholder)}"` : ''} maxlength="200" minlength="2" required autocomplete="off" enterkeyhint="search" /><input type="hidden" name="type" value="${esc(type)}" /><button class="ds-search-go" type="submit" aria-label="Search">${icon('arrow')}</button></div></form>`;
/** The questions people type into Google, answered on the page in plain words. Visible text only: no FAQ markup (see the test). Answers are our own HTML. */
const questions = (items) =>
  `<section class="seo-qa"><h2>Common questions</h2><div class="seo-faq">${items.map(([q, a]) => `<section><h3>${esc(q)}</h3><p>${a}</p></section>`).join('')}</div></section>`;
const linkCards = (items) =>
  `<ul class="seo-cards">${items.map(([href, title, text]) => `<li><a href="${href}"><strong>${esc(title)}</strong><span>${esc(text)}</span>${icon('arrow')}</a></li>`).join('')}</ul>`;

/** A deadline list: soonest first, days left beside each date (ember at 14 days or fewer). A real table, so it reads in order without CSS. */
const deadlineTable = (rows, now) =>
  `<div class="seo-table-wrap"><table class="seo-table seo-dates"><thead><tr><th scope="col">Deadline</th><th scope="col">Program</th><th scope="col">Where</th><th scope="col">Field</th></tr></thead><tbody>${rows
    .map((r) => {
      const left = daysLeft(r.deadline, now);
      const place = [r.city, r.state].filter(Boolean).join(', ');
      return `<tr${left != null && left <= 14 ? ' class="is-soon"' : ''}><td class="seo-d"><time datetime="${esc(r.deadline)}">${esc(day(r.deadline))}</time>${left != null ? `<span class="seo-left">${esc(leftText(left))}${left > 0 ? ' left' : ''}</span>` : ''}</td><td class="seo-p">${r.page ? `<a href="${r.page}">${esc(r.name)}</a>` : `<a href="${esc(httpUrl(r.url))}" target="_blank" rel="noopener">${esc(r.name)}</a>`}<span class="seo-p-meta">${[r.host, r.stipend].filter(Boolean).map(esc).join(' · ')}<span class="seo-p-place"> · ${esc(place)}</span></span>${r.page ? `<span class="seo-p-links">${ext(httpUrl(r.url), 'Official page')}${r.save ? ` <button class="seo-save" type="button" data-save="${r.save}">Save</button>` : ''}</span>` : ''}</td><td class="seo-w">${esc(place)}</td><td class="seo-f">${esc(r.field)}</td></tr>`;
    })
    .join('')}</tbody></table></div>`;

/** The first dates in a table, the rest one click away (still on the page for search engines). */
const deadlineTables = (rows, now, first = 15) =>
  rows.length <= first + 5
    ? deadlineTable(rows, now)
    : `${deadlineTable(rows.slice(0, first), now)}<details class="seo-more"><summary>Show ${rows.length - first} more deadlines</summary>${deadlineTable(rows.slice(first), now)}</details>`;

/**
 * Every deadline still ahead, soonest first: programs in the catalog with a date read on their own
 * page, then hand-checked rows that aren't in the catalog.
 */
function upcoming(reu, curated, now) {
  const mine = reu
    .filter((r) => r.deadline)
    .map((r) => {
      const fields = Object.entries(REU_FIELDS).filter(([, f]) => inField(r, f.re));
      return {
        award: String(r.id).split(':').pop(), deadline: r.deadline, name: cleanProgram(r.title), host: cleanSchool(r.institution), city: r.city, state: r.state,
        field: (fields.find(([, f]) => !f.narrow) || fields[0])?.[1].label || '', pages: fields.map(([s]) => s), stipend: r.stipend || '', url: r.site || r.url, page: programPath(r), save: saveData(r),
      };
    });
  const have = new Set(mine.map((r) => r.award));
  return stillOpen([...mine, ...(curated.reu || []).filter((r) => r.deadline && !have.has(String(r.award || '')))], now);
}

/** Hand-checked programs whose deadline hasn't passed; ones without a published date stay listed. */
export function stillOpen(rows, now) {
  const today = isoDay(now);
  return (rows || []).filter((r) => httpUrl(r.url) && (!r.deadline || r.deadline >= today)).sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
}

// ---- The night map: every light is a real entry on the page ---------------------------------------
// Drawn on the server as one small SVG (no script, no image file). Lights sit at the city, never the
// street address; places we can't find on the map are simply left off. The dot-matrix land comes from
// /atlas/us.svg (the same grid as the home atlas) and tints with `color`.
const xyCache = new Map();
/** Where a city sits in the 1000 × 620 map box, or null. */
function xy(city, state) {
  if (!city || !state) return null;
  const key = `${city}|${state}`.toLowerCase();
  if (!xyCache.has(key)) {
    const c = coordinates(String(city).replace('Cold Spg Hbr', 'Cold Spring Harbor'), state);
    const p = c ? project(c[1], c[0]) : null;
    xyCache.set(key, p ? [p[0], p[1]] : null);
  }
  return xyCache.get(key);
}
export const programXY = (r) => xy(r?.city, r?.state);
/** How many of the 50 states a list reaches (DC and the territories aren't states). */
const FIFTY = (code) => stateName(code) && !['DC', 'PR', 'GU', 'VI', 'AS', 'MP'].includes(code);
const jobXYs = (j) => (j.places || []).map((p) => xy(p.city, p.state)).filter(Boolean);
const CELL = 8;
const cellsOf = (points) => {
  const m = new Map();
  for (const p of points) {
    if (!p) continue;
    const k = `${Math.round(p[0] / CELL) * CELL} ${Math.round(p[1] / CELL) * CELL}`;
    m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
};
// A dot is a zero-length line with round caps: "M822 264h0", about ten bytes each.
const dots = (keys) => keys.map((k) => `M${k}h0`).join('');
/**
 * The map. kind: 'program' (amber) or 'intern' (warm white). lit: the page's own entries; dim: the
 * wider set they belong to (all REU sites, say), drawn faintly; pin: one place to mark.
 */
export function nightMap({ kind = 'program', lit = [], dim = [], pin = null } = {}) {
  const on = cellsOf(lit);
  const off = cellsOf(dim);
  for (const k of on.keys()) off.delete(k);
  const sizes = [[], [], []];
  for (const [k, n] of on) sizes[n >= 6 ? 2 : n >= 2 ? 1 : 0].push(k);
  const width = [4.5, 7, 10];
  const big = [...sizes[1], ...sizes[2]];
  return `<svg class="seo-map-svg k-${kind}" viewBox="0 0 1000 620" aria-hidden="true" focusable="false"><defs><filter id="seo-bloom" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter></defs><use class="seo-land" href="/atlas/us.svg#land"/>${
    off.size ? `<path class="seo-dim" stroke-width="4" d="${dots([...off.keys()])}"/>` : ''
  }${big.length ? `<path class="seo-bloom" stroke-width="22" filter="url(#seo-bloom)" d="${dots(big)}"/>` : ''}${sizes
    .map((keys, i) => (keys.length ? `<path class="seo-lit" stroke-width="${width[i]}" d="${dots(keys)}"/>` : ''))
    .join('')}${
    pin
      ? `<g class="seo-pin" transform="translate(${Math.round(pin[0])} ${Math.round(pin[1])})"><circle class="seo-pin-halo" r="46" filter="url(#seo-bloom)"/><circle class="seo-pin-ring" r="18"/><circle class="seo-pin-core" r="8"/></g>`
      : ''
  }</svg>`;
}
/** The map with its caption, for the top of a list page. */
const heroMap = (opts, caption) => (opts.lit?.length || opts.pin ? `<figure class="seo-hero-map">${nightMap(opts)}<figcaption>${esc(caption)}</figcaption></figure>` : '');

// ---- Program names that read like grant titles ---------------------------------------------------------
// The h1 keeps the whole name (search engines read it as one line); on screen the short name leads and
// the rest of the grant title becomes a smaller line under it.
const GENERIC = /^(collaborative research|reu site|reu|site|rui|research experiences? for undergraduates(\s*\(reu\))?(\s+site)?)$/i;
export function titleParts(name) {
  const m = String(name).match(/^(.{6,90}?)(:\s+|\s+[—–-]\s+)(.{8,})$/);
  if (!m) return [['main', name]];
  const [, a, sep, b] = m;
  return GENERIC.test(a.trim()) ? [['sub', a], ['sep', sep], ['main', b]] : [['main', a], ['sep', sep], ['sub', b]];
}
const titleSize = (text) => (text.length <= 34 ? 's' : text.length <= 60 ? 'm' : text.length <= 92 ? 'l' : 'xl');
/** The h1 of a program page: the same words as `named`, split into the parts the eye needs. */
function programTitle(name, host, named) {
  const parts = titleParts(name);
  const main = parts.find(([k]) => k === 'main')[1];
  const html = parts.map(([k, t]) => (k === 'sep' ? `<span class="seo-vh">${esc(t)}</span>` : `<span class="seo-title-${k}">${esc(t)}</span>`)).join('');
  return `<h1 class="seo-title t-${titleSize(main)}">${html}${named !== name ? `<span class="seo-vh">, </span><span class="seo-title-host">${esc(host)}</span>` : ''}</h1>`;
}

// ---- Pro, on the pages where someone is about to apply ----------------------------------------------------
// The week pass leads (one deadline), the trial sits beside it with its terms and the dated receipt. Hidden
// in the phone app (site.js marks html.from-app; seo.css hides .seo-buy there).
const money = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export function trialReceipt(now) {
  const charge = new Date(now + 3 * 86400000);
  return `<div class="ds-receipt-wrap" data-receipt><dl class="ds-receipt"><div><dt>Today, ${esc(money(new Date(now)))}</dt><dd>$0.00</dd><dd class="ds-receipt-note">150 AI credits</dd></div><div><dt>${esc(money(charge))}</dt><dd>$19.99</dd><dd class="ds-receipt-note">then monthly, until you cancel</dd></div></dl><p class="ds-receipt-foot">Cancel anytime from your Billing page. Payments aren’t refunded.</p></div>`;
}
function proBand({ now, left = null, what = '' }) {
  const nudge = left != null && left > 0 && left <= 45 ? `${what ? `The ${what} deadline` : 'This deadline'} is in ${left} ${left === 1 ? 'day' : 'days'}.` : 'One deadline?';
  return `<section class="seo-pro seo-buy" aria-labelledby="pro-title">
        <div class="seo-pro-head"><span class="ds-seal s-72" aria-hidden="true"></span><div><p class="ds-eyebrow">Internium Pro</p><h2 id="pro-title">Pro does the applying with you.</h2><p>It reads each listing, fills out the form, tailors your résumé and writes your emails. You check everything before it’s sent.</p></div></div>
        <div class="seo-pro-offers">
          <div class="ds-ticket seo-ticket"><div><p class="ds-stamp">Week pass</p><h3>${esc(nudge)} 7 days of Pro for $6.99.</h3><p>300 AI credits, 3 Local Scout searches. One payment, no renewal.</p><a class="button" href="/#plans/week">Get one week</a></div><div class="seo-ticket-stub" aria-hidden="true"><strong>7</strong><span>days</span></div></div>
          <div class="seo-trial trial-only"><p class="seo-trial-title">Or try it all free for 3 days</p><a class="button ghost" href="/#plans/trial">Start 3-day free trial</a><p class="fine">$0 today. Card needed. 150 AI credits. Then $19.99 a month unless you cancel.</p>${trialReceipt(now)}</div>
        </div>
      </section>`;
}

// ---- The pages -------------------------------------------------------------------------------------

const GUIDE_LINKS = {
  internships: ['/summer-internships', 'Summer internships', 'Open roles for undergraduates, refreshed nightly'],
  nearMe: ['/internships-near-me', 'Internships near me', 'How to find the local ones that never reach the big sites'],
  highSchool: ['/internships-for-high-school-students', 'High school students', 'Free and paid programs, checked one by one'],
  reu: ['/reu-programs', 'REU programs', 'Paid summer research at US universities'],
  premed: ['/summer-research-programs/pre-med', 'Pre-med summer research', 'NIH-funded programs for undergraduates'],
  ai: ['/ai-internship-finder', 'AI internship finder', 'What AI can and can’t do for your search'],
  tracker: ['/internship-application-tracker', 'Tracker template', 'Free for Excel and Google Sheets, or track in the app'],
  email: ['/guides/email-a-professor-about-research', 'Email a professor', 'Templates that don’t read like templates'],
  noExperience: ['/guides/get-an-internship-with-no-experience', 'No experience yet', 'A plan for first-years and sophomores'],
  research: ['/guides/get-undergraduate-research', 'Get into a research lab', 'Find a professor, ask well, start small'],
};
const links = (...keys) => `<h2>Keep going</h2>${linkCards(keys.map((k) => GUIDE_LINKS[k]))}`;

/** The spring students can still join: from April on, it's next year's. */
const springYear = (now) => new Date(now).getUTCFullYear() + (new Date(now).getUTCMonth() >= 3 ? 1 : 0);
/** Companies call a January start "winter" or "spring". */
const springRoles = (jobs, year) =>
  jobs.filter((j) => {
    const t = `${j.season} ${j.title}`;
    return t.includes(String(year)) && /\b(spring|winter)\b/i.test(t) && !/grad year/i.test(t) && !/summer|fall/i.test(j.season || '');
  });

/** Links between the internship lists that have enough openings to be worth a visit. */
const moreSearches = (d, current) =>
  `<p class="seo-inline">${[
    ...Object.entries({ ...INTERNSHIP_FIELDS, ...SPECIALTIES }).map(([s, f]) => [`/internships/${s}`, f.label, d.fieldCounts[s]]),
    ['/internships/remote', 'Remote', d.jobs.filter((j) => j.remote).length],
    ['/internships/spring', 'Spring', springRoles(d.jobs, springYear(d.now)).length],
  ]
    .filter(([href, , n]) => href !== current && n >= MIN_ENTRIES)
    .map(([href, label]) => `<a href="${href}">${esc(label)}</a>`)
    .join('')}</p>`;

function internshipPages(d) {
  const { year, jobs, checked } = d;
  const summer = jobs.filter((j) => new RegExp(`summer\\D*${year}|${year}\\D*summer`, 'i').test(`${j.season} ${j.title}`));
  const fresh = checked ? `Last checked ${checked}.` : '';
  const used = new Set();
  const sections = Object.entries(INTERNSHIP_FIELDS).map(([slug, f]) => {
    const list = summer.filter((j) => !used.has(j) && f.test(j.title));
    list.forEach((j) => used.add(j));
    return { slug, f, list };
  });
  const other = summer.filter((j) => !used.has(j));
  const employers = (list) => new Set(list.map((j) => j.company)).size;
  const statesOf = (list) => new Set(list.flatMap((j) => (j.places || []).map((p) => p.state)).filter(FIFTY)).size;
  const internMap = (list, caption) => heroMap({ kind: 'intern', lit: list.flatMap(jobXYs), dim: jobs.flatMap(jobXYs) }, caption);
  const pages = {
    '/summer-internships': {
      title: `Summer ${year} Internships for College Students`,
      search: { q: `summer ${year} internships for college students` },
      description: `Open summer ${year} internships for undergraduates in software, engineering, finance, marketing, design and data, checked on company job boards every night.`,
      h1: `Summer ${year} internships, open now`,
      lead: `${summer.length} summer ${year} internships for undergraduates, read straight from company job boards. ${fresh}`,
      entries: summer.length,
      live: true,
      stats: [[summer.length, `summer ${year} roles`], [employers(summer), 'employers'], [statesOf(summer), 'states']],
      map: heroMap({ kind: 'intern', lit: summer.flatMap(jobXYs) }, 'Each light is a role on this list, placed at its city.'),
      body: `<nav class="seo-jump" aria-label="Fields">${sections.filter((s) => s.list.length).map((s) => `<a href="#${s.slug}">${esc(s.f.label)} <span>${s.list.length}</span></a>`).join('')}</nav>
        ${sections
          .filter((s) => s.list.length)
          .map((s) => `<h2 id="${s.slug}">${esc(s.f.label)}</h2>${jobList(s.list.slice(0, 25))}${d.fieldCounts[s.slug] >= MIN_ENTRIES ? `<p><a href="/internships/${s.slug}">All ${esc(s.f.name)} internships, every season</a></p>` : ''}`)
          .join('')}
        ${other.length ? `<h2>Everything else</h2>${jobList(other.slice(0, 30))}` : ''}
        <h2>Internships by state</h2><p class="seo-inline">${[...d.stateJobs].filter(([s, rows]) => stateName(s) && rows.length >= MIN_ENTRIES).sort((a, b) => stateName(a[0]).localeCompare(stateName(b[0]))).map(([s, rows]) => `<a href="/internships/in/${stateSlug(s)}">${esc(stateName(s))} <span>${rows.length}</span></a>`).join('')}</p>
        <h2>What this list covers, and what it doesn’t</h2>
        <p>These roles come from ${d.boards ? `${d.boards} ` : ''}company job boards, mostly technology, engineering and finance employers. We leave out roles whose titles ask for a graduate degree, but a posting can still set a graduation year, so read it first. It isn’t every internship in the country, and most small local employers never post on a board like this. A role can also close between our nightly check and your click.</p>
        ${cta({ title: 'Looking for something local?', text: 'Tell Local Scout what you want and your city. It searches the sites of hospitals, labs, companies and city offices near you. Free with an account.', button: 'Try Local Scout' })}
        ${links('nearMe', 'noExperience', 'tracker', 'reu')}`,
    },
  };
  for (const [slug, f] of Object.entries({ ...INTERNSHIP_FIELDS, ...SPECIALTIES })) {
    const list = jobs.filter((j) => f.test(j.title));
    const now = list.filter((j) => summer.includes(j));
    const rest = list.filter((j) => !summer.includes(j));
    const Name = f.name.replace(/(^|\s)(?!and\b)[a-z]/g, (c) => c.toUpperCase());
    pages[`/internships/${slug}`] = {
      title: `${Name} Internships for Undergraduates (${now.length && Name.length < 18 ? 'Summer ' : ''}${year})`,
      search: { q: `${f.name} internships for undergraduates` },
      description: `${list.length} ${f.name} internships for undergraduates and college students${now.length ? `, ${now.length} of them for summer ${year}` : ''}. Read from company job boards every night, with direct links to apply.`,
      h1: `${f.name[0].toUpperCase()}${f.name.slice(1)} internships for undergraduates`,
      lead: `${f.intro} ${list.length} open roles. ${fresh}`,
      crumbs: [['/summer-internships', 'Internships']],
      entries: list.length,
      live: true,
      stats: [[list.length, 'open roles'], [now.length, `for summer ${year}`], [employers(list), 'employers']],
      map: internMap(list, `Each bright light is a ${f.name} role on this list, placed at its city.`),
      body: `${now.length ? `<h2>Summer ${year}</h2>${jobList(now.slice(0, 80))}` : ''}
        ${rest.length ? `<h2>${now.length ? 'Other seasons, or no season given' : 'Open roles'}</h2>${jobList(rest.slice(0, 60))}` : ''}
        <p>We leave out roles whose titles ask for a graduate degree. A posting can still set a graduation year or work-permit rule, so read it first.</p>
        <h2>Getting one of these</h2><ul>${f.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <h2>More internship searches</h2>${moreSearches(d, `/internships/${slug}`)}
        ${cta({ title: 'Save the ones you like', text: 'Keep roles, deadlines and follow-ups in one place. Searching, saving and tracking are free.', href: searchHref(`${f.name} internships for undergraduates`), button: 'Search in Internium' })}
        ${links('internships', 'nearMe', 'noExperience', 'tracker')}`,
    };
  }
  // Remote roles and the coming spring: both are typed as whole phrases, and both cut across fields.
  const byField = (list) => {
    const left = new Set(list);
    const groups = Object.values(INTERNSHIP_FIELDS).map((f) => {
      const rows = [...left].filter((j) => f.test(j.title));
      rows.forEach((j) => left.delete(j));
      return [f.label, rows];
    });
    return [...groups, ['Everything else', [...left]]].filter(([, rows]) => rows.length).map(([name, rows]) => `<h3>${esc(name)}</h3>${jobList(rows.slice(0, 40))}`).join('');
  };
  const remote = jobs.filter((j) => j.remote);
  pages['/internships/remote'] = {
    title: `Remote Internships for College Students (${year})`,
    description: `${remote.length} internships that can be done remotely, from company job boards we check every night, plus how to spot fake remote internships.`,
    h1: 'Remote internships for college students',
    search: { q: 'remote internships for college students' },
    lead: `${remote.length} open roles whose posting allows remote work. Some also have an office you can choose. ${fresh}`,
    crumbs: [['/summer-internships', 'Internships']],
    entries: remote.length,
    live: true,
    stats: [[remote.length, 'open roles'], [employers(remote), 'employers']],
    body: `<h2>Open roles</h2>${byField(remote)}
      <h2>Before you apply</h2>
      <ul><li><strong>Read what “remote” means.</strong> Many postings still require you to live in certain states or work set hours.</li>
      <li><strong>Watch for fakes.</strong> A real employer never asks you to pay, buy equipment from a link, or cash a check. Find the same role on the company’s own careers page before you send anything.</li>
      <li><strong>Ask how interns are supported.</strong> Who do you talk to every day? Good remote internships have a quick answer.</li></ul>
      <h2>More internship searches</h2>${moreSearches(d, '/internships/remote')}
      ${links('internships', 'nearMe', 'noExperience', 'tracker')}`,
  };
  const spring = springYear(d.now);
  const springJobs = springRoles(jobs, spring);
  pages['/internships/spring'] = {
    title: `Spring ${spring} Internships and Co-ops`,
    description: `${springJobs.length} spring and winter ${spring} internships and co-ops for undergraduates, read from company job boards every night, with direct links to apply.`,
    h1: `Spring ${spring} internships and co-ops`,
    search: { q: `spring ${spring} internships` },
    lead: `${springJobs.length} open roles that start in winter or spring ${spring}. Companies use both names for a January start. ${fresh}`,
    crumbs: [['/summer-internships', 'Internships']],
    entries: springJobs.length,
    live: true,
    stats: [[springJobs.length, 'open roles'], [employers(springJobs), 'employers']],
    map: internMap(springJobs, 'Each bright light is a spring role on this list, placed at its city.'),
    body: `<h2>Open roles</h2>${byField(springJobs)}
      <h2>Making a spring internship work</h2>
      <ul><li><strong>Full time or part time?</strong> Many of these are full-time co-ops, so ask your registrar about a leave or co-op credit before you accept.</li>
      <li><strong>Check aid and housing.</strong> A semester away can change financial aid, campus housing and, for international students, visa rules. Ask each office first.</li>
      <li><strong>Less competition.</strong> Most students only look at summer, so the same team is often easier to join in spring.</li></ul>
      <h2>More internship searches</h2>${moreSearches(d, '/internships/spring')}
      ${links('internships', 'nearMe', 'noExperience', 'tracker')}`,
  };
  const states = new Map();
  for (const j of jobs) for (const s of new Set((j.places || []).map((p) => p.state).filter(Boolean))) states.set(s, [...(states.get(s) || []), j]);
  const stateRows = [...states].filter(([s]) => stateName(s)).sort((a, b) => b[1].length - a[1].length);
  pages['/internships-near-me'] = {
    title: 'Internships Near Me: Find Local Internships',
    description: 'How to find internships near you that never reach the big job sites: who to ask, what to say, and which open roles are in your state right now.',
    h1: 'Internships near you, including the ones nobody posts',
    search: { q: '', placeholder: 'A field and a city, like marketing in Boston' },
    lead: 'The big job sites are strongest on large companies in a few cities. Most towns have a hospital, a lab, a city office and small firms that take students and rarely advertise it. Here’s how to reach them.',
    entries: Infinity,
    live: true,
    map: heroMap({ kind: 'intern', lit: jobs.flatMap(jobXYs) }, 'Each light is an open role from the job boards we read. The dark places are where Local Scout helps.'),
    body: `<h2>Where local internships hide</h2>
      <ul><li><strong>Hospitals and clinics.</strong> Look for “volunteer services”, “student programs” and “research” in the site’s menu, not only “careers”.</li>
      <li><strong>City and county offices.</strong> Parks, planning, public health, libraries and the mayor’s office often take students. Try the human resources page and the department’s own page.</li>
      <li><strong>Colleges near you.</strong> Labs, museums and athletic departments sometimes take students from other schools, especially in summer.</li>
      <li><strong>Small firms.</strong> Accountants, architects, vets, law offices, design studios and local news. Few post a role, and many will talk to a student who asks well.</li>
      <li><strong>Nonprofits.</strong> They usually need help with events, writing, data and social media. Ask about pay or a stipend at the start.</li></ul>
      <h2>How to ask when there’s no posting</h2>
      <ol><li>Pick ten places within a distance you can really travel.</li><li>Find a person, not an info@ address: the department head, the lab manager or the owner.</li>
      <li>Write five sentences: who you are, the one thing about their work that interests you, what you could help with, when you’re free, and a small ask such as a 15-minute call.</li>
      <li>Follow up once, a week to ten days later.</li></ol>
      ${cta({ title: 'Let Local Scout do the looking', text: 'Say what you want and your city. It searches the websites of places near you, checks which postings look open, and points out places worth emailing. Free with an account.', button: 'Scout my city' })}
      ${stateRows.length ? `<h2>Open roles by state</h2><p>From the company job boards we check every night. ${fresh} A short list for your state says more about which boards we read than about your state.</p><p class="seo-inline">${stateRows.filter(([, list]) => list.length >= MIN_ENTRIES).map(([s, list]) => `<a href="/internships/in/${stateSlug(s)}">${esc(stateName(s))} <span>${list.length}</span></a>`).join('')}</p>${stateRows.filter(([, list]) => list.length < MIN_ENTRIES).map(([s, list]) => `<details class="seo-state"><summary>${esc(stateName(s))} <span>${list.length}</span></summary>${jobList(list)}</details>`).join('')}` : ''}
      ${links('internships', 'noExperience', 'highSchool', 'email')}`,
  };
  return pages;
}

function researchPages(d) {
  const { year, reu, health, researchChecked } = d;
  const { soon } = d;
  const curatedChecked = day(d.curated.checked);
  const fresh = researchChecked ? `Records last updated ${researchChecked}.` : '';
  const facts = `<h2>How REU programs work</h2>
      <ul><li><strong>What it is.</strong> REU stands for Research Experiences for Undergraduates. The National Science Foundation pays universities to host small groups of students for a summer of real research.</li>
      <li><strong>Pay.</strong> Students get a stipend, and many sites also cover housing and travel. Each site sets its own amounts.</li>
      <li><strong>Who can apply.</strong> Undergraduates. Students paid from NSF’s REU funds must be US citizens, US nationals or permanent residents, though a few sites fund other students separately.</li>
      <li><strong>When.</strong> Most deadlines fall between January and March, and each site has its own.</li>
      <li><strong>How.</strong> Apply to each site separately, through its own page or NSF’s shared application site, ${ext('https://www.nsfetap.gov/', 'ETAP')}. Most ask for a transcript, a short statement and one or two letters.</li></ul>`;
  const pages = {
    '/reu-programs': {
      title: reu.length >= MIN_ENTRIES ? `${reu.length} REU Programs for Summer ${year}: Deadlines by Field` : `REU Programs for Summer ${year}: Deadlines by Field`,
      description: `Every NSF REU program with funding on record through summer ${year}: ${reu.length} paid summer research programs for undergraduates, by field and state, with deadlines we checked and how to apply.`,
      h1: `REU programs for summer ${year}`,
      search: { q: 'summer research programs for undergraduates', type: 'research' },
      offer: true,
      lead: `${reu.length} paid summer research programs for undergraduates, taken from National Science Foundation records that show funding into summer ${year}. ${fresh}`,
      entries: reu.length,
      live: true,
      stats: [[reu.length, 'programs'], [soon.length, 'deadlines checked'], [new Set(reu.map((r) => r.state).filter(FIFTY)).size, 'states']],
      map: heroMap({ kind: 'program', lit: reu.map(programXY) }, 'Each light is one of these programs, placed at its city.'),
      body: `${soon.length ? `<h2>Upcoming deadlines we checked</h2><p>Read from each program’s own page${curatedChecked ? ` on ${esc(curatedChecked)}` : ""}. Dates can change, so confirm before you plan around one.</p>${deadlineTables(soon, d.now)}${OFFER_HERE}` : ''}
        <h2>By field</h2>${linkCards(BROAD_FIELDS.filter(([s]) => d.reuCounts[s] >= MIN_ENTRIES).map(([s, f]) => [`/reu-programs/${s}`, f.label, `${d.reuCounts[s]} programs`]))}
        <p class="seo-inline">${Object.entries(REU_FIELDS).filter(([s, f]) => f.narrow && d.reuCounts[s] >= MIN_ENTRIES).map(([s, f]) => `<a href="/reu-programs/${s}">${esc(f.label)}</a>`).join('')}</p>
        ${facts}
        <h2>By state</h2><p>Funding on record is a strong sign a program is running, but not a promise that it’s taking students this summer. Each program has its own page here with what the record says and how to find this year’s dates.</p>
        <p class="seo-inline">${byState(reu).filter(([, rows]) => rows.length >= MIN_ENTRIES).map(([name, rows]) => `<a href="/reu-programs/in/${slugify(name)}">${esc(name)} <span>${rows.length}</span></a>`).join('')}</p>${stateDetails(reu)}
        ${questions([
          ['What does REU stand for?', 'Research Experiences for Undergraduates. It’s a National Science Foundation program that pays universities and research centers to host small groups of undergraduates for a summer of research.'],
          [`When are REU deadlines for summer ${year}?`, `Many sites open applications in late fall and close between January and March ${year}. Each site sets its own date, so check the program’s page before you plan around one.`],
          ['Are REU programs paid?', 'Yes. Students get a stipend, and many sites also cover housing, meals or travel. Each site sets its own amounts.'],
          ['Do I need research experience to get into an REU?', 'No. REUs are meant for students who are new to research, and many sites look for students from colleges with few research openings of their own. A clear statement about why the project interests you matters more than past lab work.'],
          ['Can international students do an REU?', 'Students paid from NSF’s REU funds must be US citizens, US nationals or permanent residents. A few sites fund other students from separate money, and their pages say so.'],
          ['How many REU programs should I apply to?', 'There’s no set number. Each site takes a small group, so applying to several improves your chances. A statement written for each site’s projects reads better than one general statement sent everywhere.'],
        ])}
        ${cta({ title: 'Find programs that fit you', text: 'Search research programs and newly funded labs by topic and distance, and keep your deadlines in one place. Free.', href: '/#discover', button: 'Search research' })}
        ${links('premed', 'email', 'research', 'tracker')}`,
    },
  };
  for (const [slug, f] of Object.entries(REU_FIELDS)) {
    const list = reu.filter((r) => inField(r, f.re));
    const Name = f.name.replace(/(^|\s)(?!and\b)[a-z]/g, (c) => c.toUpperCase());
    const dates = soon.filter((r) => (r.pages || []).includes(slug));
    pages[`/reu-programs/${slug}`] = {
      title: `${Name} REU Programs for Summer ${year}`,
      search: { q: `${f.name} summer research for undergraduates`, type: 'research' },
      offer: true,
      description: `${list.length} ${f.name} REU programs (REUs) with NSF funding on record through summer ${year}: paid summer research for undergraduates, listed by state, with deadlines and how to apply.`,
      h1: `${Name} REU programs, summer ${year}`,
      lead: `${f.intro} ${list.length} paid summer research programs with NSF funding on record into summer ${year}. ${fresh}`,
      crumbs: [['/reu-programs', 'REU programs']],
      entries: list.length,
      live: true,
      stats: [[list.length, 'programs'], [dates.length, 'deadlines checked'], [new Set(list.map((r) => r.state).filter(FIFTY)).size, 'states']],
      map: heroMap({ kind: 'program', lit: list.map(programXY), dim: reu.map(programXY) }, `Each bright light is a ${f.name} program, placed at its city.`),
      body: `${dates.length ? `<h2>Upcoming deadlines we checked</h2><p>Read from each program’s own page${curatedChecked ? ` on ${esc(curatedChecked)}` : ''}. Confirm before you plan around one.</p>${deadlineTables(dates, d.now)}${OFFER_HERE}` : ''}
        <h2>Before you apply</h2><p>${esc(f.note)}</p><p>Most deadlines fall between January and March. <a href="/reu-programs">How REU programs work, who can apply and how</a>.</p>
        ${byState(list).length > 3 ? `<nav class="seo-jump" aria-label="States">${byState(list).map(([s, rows]) => `<a href="#in-${slugify(s)}">${esc(s)} <span>${rows.length}</span></a>`).join('')}</nav>` : ''}
        ${byState(list).map(([s, rows]) => `<h2 class="seo-state-name" id="in-${slugify(s)}">${Name} REU programs in ${esc(s)}</h2>${programList(rows)}`).join('')}
        ${questions([
          [`When are ${f.name} REU deadlines for summer ${year}?`, `Most fall between January and March ${year}, and each site sets its own. ${dates.length ? 'The table at the top lists the dates we checked on each program’s page.' : 'Search the program’s name with the school’s name to find this year’s page and dates.'}`],
          [`Are ${f.name} REUs paid?`, 'Yes. NSF REU sites pay students a stipend, and many also cover housing and travel. Each site sets its own amounts, so check the program’s page.'],
          [`Who can apply to a ${f.name} REU?`, 'Undergraduates, including many first- and second-year students. Students paid from NSF’s REU funds must be US citizens, US nationals or permanent residents. No research experience is needed: REUs are meant for students who are new to it.'],
          [`What if I don’t get into a ${f.name} REU?`, `Ask a professor at your own college, or one nearby, whether you could help in their lab this summer. Professors with new grants often need help. <a href="/guides/email-a-professor-about-research">How to email a professor about research</a>.`],
        ])}
        <h2>Other fields</h2><p class="seo-inline">${Object.entries(REU_FIELDS).filter(([s]) => s !== slug && d.reuCounts[s] >= MIN_ENTRIES).map(([s, x]) => `<a href="/reu-programs/${s}">${esc(x.label)}</a>`).join('')}</p>
        ${cta({ title: 'No REU? Try a lab near you', text: 'Internium also lists labs with new grants, which are worth a short email. Searching is free.', href: searchHref(`${f.name} research`, 'research'), button: 'Search research' })}
        ${links('reu', 'email', 'research', 'tracker')}`,
    };
  }
  // Pre-med: the well-known programs we checked, then the NIH records by what they study and by state.
  const premed = stillOpen(d.curated.premed, d.now);
  const premedChecked = day(d.curated.premedChecked);
  const left = new Set(health);
  const areas = HEALTH_AREAS.map(([slug, label, re]) => {
    const rows = [...left].filter((r) => inField(r, re));
    rows.forEach((r) => left.delete(r));
    return [slug, label, rows];
  }).filter(([, , rows]) => rows.length);
  if (left.size) areas.push(['general', 'General biomedical research', [...left]]);
  const premedRow = (r) =>
    `<tr${r.deadline && daysLeft(r.deadline, d.now) <= 14 ? ' class="is-soon"' : ''}><td class="seo-d">${r.deadline ? `<time datetime="${esc(r.deadline)}">${esc(day(r.deadline))}</time><span class="seo-left">${esc(leftText(daysLeft(r.deadline, d.now)))}${daysLeft(r.deadline, d.now) > 0 ? ' left' : ''}</span>` : 'Check the page'}</td><td class="seo-p">${ext(httpUrl(r.url), r.name)}<span class="seo-p-meta">${esc(r.host)}<span class="seo-p-place"> · ${esc([r.place, r.pay].filter(Boolean).join(' · '))}</span></span></td><td class="seo-w">${esc(r.place)}</td><td class="seo-f"><span class="seo-pay">${esc(r.pay)}</span><span>${esc(r.who)}</span></td></tr>`;
  pages['/summer-research-programs/pre-med'] = {
    title: `Pre-Med Summer Programs and Internships for Undergraduates ${year}`,
    search: { q: 'pre-med summer research for undergraduates', type: 'research' },
    offer: true,
    description: `Pre-med summer programs, internships and research for undergraduates in ${year}: ${premed.length ? `${premed.length} well-known paid programs with deadlines we checked, ` : ''}${health.length} NIH-funded programs by research area and state, and how to get clinical experience.`,
    h1: `Pre-med summer programs, internships and research for undergraduates`,
    lead: `${premed.length ? `${premed.length} well-known paid programs with summer ${year} deadlines read from their own pages, and ` : ''}${health.length} more programs from National Institutes of Health records that mention undergraduates and show funding into summer ${year}. ${fresh}`,
    crumbs: [['/reu-programs', 'Research programs']],
    entries: health.length + premed.length,
    live: true,
    stats: [[premed.length, 'programs we checked'], [health.length, 'NIH-funded programs']],
    map: heroMap({ kind: 'program', lit: health.map(programXY) }, 'Each light is an NIH-funded program on this page, placed at its city.'),
    body: `<nav class="seo-jump" aria-label="On this page"><a href="#deadlines">Deadlines</a><a href="#research">Research programs</a><a href="#clinical">Clinical experience</a><a href="#by-state">By state</a><a href="#gap-year">Gap year</a></nav>
      ${premed.length ? `<h2 id="deadlines">Pre-med summer programs for undergraduates: ${year} deadlines</h2>
      <p>Paid programs at medical schools, hospitals and research institutes that take students from any college. We read each date on the program’s own page${premedChecked ? ` on ${esc(premedChecked)}` : ''}. Dates can change, so confirm before you plan around one.</p>
      <div class="seo-table-wrap"><table class="seo-table seo-dates"><thead><tr><th>Deadline</th><th>Program</th><th>Where</th><th>Pay, and who can apply</th></tr></thead><tbody>${premed.map(premedRow).join('')}</tbody></table></div>
      <p>Most of these ask for a transcript, a statement and two letters, and several close on the same day. Start the letters first.</p>` : ''}
      <h2>Read this first</h2>
      <ul><li><strong>Research and clinical time are different things.</strong> Medical schools look for both, plus service to others. The programs above are mostly research; clinical experience usually comes from a hospital job or volunteering, covered below.</li>
      <li><strong>The famous programs take very few students.</strong> Apply to several, and line up a local option as well: a lab at your own college, a scribe job or a hospital volunteer role.</li>
      <li><strong>The NIH runs its own internship.</strong> It places students in NIH labs and has one application for all of them. Start at ${ext('https://www.training.nih.gov/', 'the NIH training office')}.</li></ul>
      <h2 id="research">Research opportunities for pre-med students, by area</h2>
      <p>These come from NIH education grants. Most run a summer or year-round program, but some serve only certain schools or regions, and a few are mainly for other students, so open the program’s page to see who can apply. Each one has its own page here.</p>
      ${areas.map(([slug, label, rows]) => `<details class="seo-state" id="${slug}"><summary>${esc(label)} <span>${rows.length}</span></summary>${programList(rows)}</details>`).join('')}
      <h2 id="clinical">Clinical experience and pre-med internships</h2>
      <p>Most useful pre-med summers don’t carry the word “internship”. Look for these titles on hospital, university and health department job pages, which rarely appear on internship sites:</p>
      <ul><li><strong>Clinical research assistant.</strong> Helping a study team screen and enroll patients. Research and patient contact in one role.</li>
      <li><strong>Medical scribe.</strong> Writing notes alongside a doctor. Often paid, with on-the-job training.</li>
      <li><strong>EMT, nursing assistant or patient care technician.</strong> Each needs a short course first, so start in the spring.</li>
      <li><strong>Hospital volunteer.</strong> Applications can take weeks, so apply in the spring for summer.</li>
      <li><strong>Public health intern.</strong> City and county health departments take students for outreach, data and program work.</li></ul>
      <p><a href="/internships-near-me">How to find and ask for local roles nobody posts</a>.</p>
      <h2 id="by-state">Pre-med summer research programs by state</h2>${stateDetails(health)}
      <h2 id="gap-year">If you’re planning a gap year</h2>
      <p>Summer programs are for current students. For a year or two after graduating, look for full-time research assistant and clinical research coordinator jobs at medical schools and hospitals, and for the NIH’s postbaccalaureate program at ${ext('https://www.training.nih.gov/', 'its training office')}. Labs with new grants are the ones hiring: you can search them by topic and distance in ${SITE}.</p>
      ${questions([
        ['Do medical schools require an internship?', 'No. Medical schools look for clinical experience, service to others and, often, research. An internship is one way to get those, and a summer as a scribe or clinical research assistant counts just as much.'],
        ['Are there paid pre-med summer programs?', `Yes. ${premed.length ? 'Every program in the table at the top pays a stipend or an hourly wage, and several add housing. ' : ''}Scribe and research assistant jobs are usually paid too.`],
        [`When are pre-med summer ${year} program deadlines?`, `Most structured programs close between early January and early February ${year}${premed.length ? ', as the table at the top shows' : ''}. Hospital jobs and volunteer roles open later, so ask about those in March and April.`],
        ['Can first-year students apply?', 'Some programs take students after their first year, but many ask for sophomores and juniors. The table says who can apply to each. First-years often do better asking a professor at their own college.'],
        ['Can international students apply?', 'A few can: the table notes which programs take students on a visa or of any nationality. Programs paid from federal training grants usually require US citizenship or permanent residency.'],
        ['Can I do research as a pre-med with no experience?', 'Yes. Many professors take students with no lab experience if they ask well and can commit time. <a href="/guides/get-undergraduate-research">How to get into a research lab</a>.'],
      ])}
      ${cta({ title: 'Find hospitals and labs near you', text: 'Local Scout looks through hospital, lab and clinic websites around your city and points out places worth emailing. Free with an account.', button: 'Scout my city' })}
      ${links('reu', 'nearMe', 'email', 'research')}`,
  };
  return pages;
}

function highSchoolPage(d) {
  const open = stillOpen(d.curated.highSchool, d.now);
  const checked = day(d.curated.checked);
  // Groups keep the order of the file (medical first: it's what high school students search for most).
  const groups = new Map(d.curated.highSchool.map((r) => [r.group || 'More programs', []]));
  for (const r of open) groups.set(r.group || 'More programs', [...(groups.get(r.group || 'More programs') || []), r]);
  const row = (r) =>
    `<li><a class="seo-row" href="${esc(httpUrl(r.url))}" target="_blank" rel="noopener"><span class="seo-row-light" aria-hidden="true"></span><span class="seo-row-main"><strong class="seo-row-title">${esc(r.name)}</strong><span class="seo-row-meta">${[r.host, r.place].filter(Boolean).map(esc).join(' · ')}</span><span class="seo-row-note">${[r.who, r.pay].filter(Boolean).map(esc).join(' · ')}</span></span><span class="seo-row-end${r.deadline ? ' is-date' : ''}">${r.deadline ? `<span class="seo-vh">Apply by </span><time datetime="${esc(r.deadline)}">${esc(shortDay(r.deadline))}</time>` : r.usually ? `Usually ${esc(r.usually)}` : 'See its page'}</span></a></li>`;
  return {
    '/internships-for-high-school-students': {
      title: `Internships for High School Students (Summer ${d.year})`,
      description: `Free and paid internships and research programs for high school students: medical, engineering, STEM, business and more. Each one checked on its official page.`,
      h1: `Internships and research programs for high school students`,
      lead: `${open.length} programs that are free to attend or pay you. We opened each official page${checked ? ` on ${checked}` : ''} to check who can apply. Nothing here charges tuition.`,
      entries: open.length,
      modified: d.curated.checked,
      stats: [[open.length, 'programs, each opened on its official page']],
      body: `${[...groups].filter(([, rows]) => rows.length).map(([g, rows]) => `<h2>${esc(g)}</h2><ul class="seo-list seo-hs">${rows.map(row).join('')}</ul>`).join('')}
        <h2>No program near you? Make your own</h2>
        <p>Most students don’t get into the famous programs, because those take very few people. A local summer you set up yourself can teach you as much. Ask a vet, a lab, a small business, a city office or a newspaper whether you could help for a few weeks. <a href="/internships-near-me">How to ask when there’s no posting</a>.</p>
        <h2>Protect yourself</h2>
        <ul><li>Be careful with programs that charge thousands of dollars and call it an internship. Paying isn’t proof of quality, and colleges know the difference.</li>
        <li>Never send a Social Security number or bank details just to apply. A few well-known programs charge a small application fee, so ask for a waiver if it’s a problem.</li>
        <li>Tell a parent or guardian before you meet or work for anyone new. If you’re under 18, many places need their signature and a work permit.</li></ul>
        <h2>A short plan</h2>
        <ol><li><strong>December and January:</strong> pick five programs and ask two teachers for letters.</li><li><strong>January to March:</strong> apply. Most summer deadlines land here.</li><li><strong>March and April:</strong> email ten local places while you wait.</li></ol>
        ${links('nearMe', 'email', 'noExperience', 'tracker')}`,
    },
  };
}

function guidePages() {
  const out = {};
  for (const [path, g] of Object.entries(GUIDES)) out[path] = { ...g, entries: Infinity, body: g.body, after: `${g.cta ? cta(g.cta) : ''}${links(...g.next)}` };
  return out;
}

function hubPage(d) {
  const k = GUIDE_LINKS;
  return {
    '/guides': {
      title: 'Internship and Research Guides for Students',
      description: 'Free lists and guides: summer internships, REU programs, high school programs, emailing professors, getting experience, and a tracker to keep it organized.',
      h1: 'Find the right place to start',
      lead: 'Live lists and short, practical guides. Free to read, no account needed.',
      entries: Infinity,
      modified: '2026-12-07',
      body: `<h2>Open now</h2>${linkCards([k.internships, k.reu, k.premed, k.highSchool])}
        <h2>Internships by field</h2>${moreSearches(d, '')}
        <h2>Summer research by field</h2><p class="seo-inline">${Object.entries(REU_FIELDS).filter(([s]) => d.reuCounts[s] >= MIN_ENTRIES).map(([s, f]) => `<a href="/reu-programs/${s}">${esc(f.label)}</a>`).join('')}</p>
        <h2>Summer research by state</h2><p class="seo-inline">${byState(d.reu).filter(([, rows]) => rows.length >= MIN_ENTRIES).map(([name]) => `<a href="/reu-programs/in/${slugify(name)}">${esc(name)}</a>`).join('')}</p>
        <h2>How to</h2>${linkCards([k.noExperience, k.email, k.research, k.nearMe, k.tracker, k.ai])}`,
    },
  };
}

// ---- One page per program -----------------------------------------------------------------------------

const monthYear = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.valueOf()) ? '' : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
/** What the grant record says the program does: whole sentences only, without the title it starts with. */
export function programAbout(r) {
  const short = String(r.summary || '').replace(/…$/, '').trim();
  const topics = String(r.topics || '');
  const at = short.length > 40 ? topics.indexOf(short.slice(0, 40)) : -1;
  const text = (at >= 0 ? topics.slice(at) : String(r.summary || '')).replace(/\s+/g, ' ').trim();
  const whole = /…$/.test(text) ? text.replace(/[^.!?]*…$/, '').trim() : text;
  return whole.length >= 80 ? whole : text.replace(/…$/, '').trim();
}
const fieldsOf = (r) => Object.entries(REU_FIELDS).filter(([, f]) => inField(r, f.re));
/** What "Save to my list" puts in the browser: the same item the app's own search would save. */
const saveData = (r) => {
  const { email, distance, foundAt, ...item } = programResult(r, null, '');
  return esc(JSON.stringify({ ...item, title: cleanProgram(r.title), host: cleanSchool(r.institution), institution: cleanSchool(r.institution), ...(r.deadline ? { deadline: r.deadline, deadlineEvidence: `Apply by ${day(r.deadline)}, read from the program’s own page. Confirm it there.` } : {}), ...(ownSite(r) ? { url: ownSite(r) } : {}) }));
};
/**
 * The program file: each fact with where it came from, and what we couldn't check said plainly.
 * rows: [label, value (HTML), source (HTML), unknown?]
 */
const facts = (rows) =>
  `<dl class="seo-facts">${rows
    .filter(([, v]) => v)
    .map(([k, v, src, unknown]) => `<div class="seo-fact${unknown ? ' is-unknown' : ''}"><dt>${esc(k)}</dt><dd><span class="seo-fact-v">${v}</span>${src ? `<small class="seo-src">${src}</small>` : ''}</dd></div>`)
    .join('')}</dl>`;
const webSearch = (q) => `https://www.google.com/search?${new URLSearchParams({ q })}`;

// ---- Program pages: pieces that make a visitor stay and try something ----------------------------
// Line icons drawn inline (attributes, not style, so the CSP is happy).
const ICONS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  ext: '<path d="M14 5h5v5M19 5l-8 8"/><path d="M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V8.5A1.5 1.5 0 0 1 6.5 7H10"/>',
  bookmark: '<path d="M7 4.5h10a.5.5 0 0 1 .5.5v14.5L12 16l-5.5 3.5V5a.5.5 0 0 1 .5-.5z"/>',
  pin: '<path d="M12 21s-6.5-5.8-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.2 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.3"/>',
  people: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19.5c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M20.5 19.5c0-2.4-1.4-4.4-3.5-5.2"/>',
  check: '<rect x="4.5" y="3.5" width="15" height="17" rx="2.5"/><path d="m8.5 12 2.4 2.4 4.6-4.8"/>',
  pen: '<path d="M4.5 19.5h3.8L19 8.8a2.7 2.7 0 0 0-3.8-3.8L4.5 15.7z"/><path d="m13.6 6.6 3.8 3.8"/>',
  form: '<rect x="4.5" y="3.5" width="15" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  cash: '<rect x="3" y="6.5" width="18" height="11" rx="2.5"/><circle cx="12" cy="12" r="2.4"/>',
  cap: '<path d="m2.5 9.5 9.5-4.8 9.5 4.8-9.5 4.8z"/><path d="M6.5 11.5v4.3c0 1.4 2.5 2.7 5.5 2.7s5.5-1.3 5.5-2.7v-4.3"/>',
  user: '<circle cx="12" cy="8.5" r="3.4"/><path d="M5.5 19.5c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7.5 7.5 5.5 7.5-5.5"/>',
};
const icon = (k) => `<svg class="seo-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;

/** "Dr. Kymissis" from "Ioannis Kymissis" (a suffix like Jr. is skipped). */
export function lastName(full) {
  const words = String(full || '').replace(/[,.]/g, ' ').trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && /^(jr|sr|ii|iii|iv|phd|md)$/i.test(words[words.length - 1])) words.pop();
  return words.length > 1 ? words[words.length - 1] : '';
}

/**
 * The free email: a short, specific first message to the person who runs the program, written as
 * the visitor types (public/js/site.js). A template filled in the browser: nothing typed leaves it,
 * no account, no AI. {first} {year} {major} {school} are the visitor's; the rest is the program's.
 */
export function emailDraft({ name, host, pi, topic, year }) {
  const last = lastName(pi);
  const subject = `Question about ${name} (summer ${year})`;
  const lines = [
    `Dear ${last ? `Dr. ${last}` : `${name} team`},`,
    `My name is {first}, and I’m a {year} studying {major} at {school}. I’m planning to apply to ${name} at ${host} for summer ${year}${topic ? `, and the program’s focus on ${topic} is exactly what I hope to work on` : ''}.`,
    'Before I apply, may I ask: is there a project or skill you’d suggest I mention in my application? And does the program take students at my stage?',
    'Thank you for your time.',
    'Best,\n{first}',
  ];
  return { subject, lines, blank: { first: '[Your name]', year: '[your year]', major: '[your major]', school: '[your college]' } };
}
const fillBlank = (text, blank) => text.replace(/\{(first|year|major|school)\}/g, (_, k) => blank[k]);

function draftBox({ r, name, host, topic, year, find }) {
  const t = emailDraft({ name, host, pi: r.pi, topic, year });
  const who = lastName(r.pi) ? `Dr. ${lastName(r.pi)}` : 'the program';
  const body = t.lines.map((l) => fillBlank(l, t.blank));
  const mailto = `mailto:?${new URLSearchParams({ subject: t.subject, body: body.join('\n\n') }).toString().replace(/\+/g, '%20')}`;
  const input = (n, label, extra) => `<label><span>${label}</span><input name="${n}" ${extra} /></label>`;
  return `<section class="seo-try" aria-labelledby="try-title" data-draft="${esc(JSON.stringify(t))}">
        <div class="seo-try-head"><p class="ds-eyebrow seo-try-kicker">Free · no account needed</p>
        <h2 id="try-title">Write to ${esc(who)} in a minute</h2>
        <p>A short, specific question before the deadline gets you noticed. Fill in four things and your email writes itself. Nothing you type leaves this page.</p></div>
        <div class="seo-try-grid">
          <form class="seo-try-form" autocomplete="on">
            ${input('first', 'First name', 'autocomplete="given-name" maxlength="40" placeholder="Maya"')}
            <label><span>Year</span><select name="year"><option value="">Choose</option><option>first-year student</option><option>sophomore</option><option>junior</option><option>senior</option><option>community college student</option></select></label>
            ${input('major', 'Major', 'maxlength="60" placeholder="Chemistry"')}
            ${input('school', 'College', 'autocomplete="organization" maxlength="80" placeholder="Hunter College"')}
          </form>
          <div class="seo-try-out ds-paper">
            <p class="seo-try-to"><span>To</span><strong>${esc(r.pi || `${name} team`)}</strong></p>
            <p class="seo-try-subject"><span>Subject</span><strong data-subject>${esc(t.subject)}</strong></p>
            <div class="seo-try-body" data-body>${body.map((l) => `<p>${esc(l).replace(/\n/g, '<br />')}</p>`).join('')}</div>
            <p class="seo-try-actions"><button class="button" type="button" data-copy>Copy email</button><a class="button ghost" data-mailto href="${esc(mailto)}">Open in my email app</a></p>
          </div>
        </div>
        <ul class="seo-try-more">
          <li><span class="free-badge">Free account</span><span>${r.pi ? `Find ${esc(r.pi)}’s email and page when they’re public, ` : 'See the program in your search, '}and track your reply next to your other applications.</span><a href="${esc(searchHref(find, 'research'))}">Open in ${SITE}</a></li>
          <li class="pro"><span class="pro-badge">Pro</span><span>Writes this email and your statement of interest from your profile and résumé, then reads the application form with you and fills in what it can.</span><a href="/pricing">See Pro</a></li>
        </ul>
      </section>`;
}

// What Internium does, as it works today (pricing page and AGENTS.md): [icon, title, tag, text, link].
const OFFERS = [
  ['search', 'Search programs and labs', 'Free', 'REUs, research programs, newly funded labs and internships, each with where it came from.', '/#discover'],
  ['pin', 'Local Scout', 'Free account', 'Finds labs and employers near you and checks their own websites for openings. 4 searches a month.', '/#ai/local'],
  ['people', 'Connect with professors', '2 free a month', 'Name a topic and get people who recently led research on it, with the email on their own page.', '/#ai/connect'],
  ['check', 'Track your applications', 'Free', 'Each program you save gets its steps, its deadline and reminders, in one list.', '/#applications'],
  ['pen', 'Statements and emails, drafted', 'Pro', 'Your statement of interest, cover letters and emails, written from your profile and résumé for you to edit.', '/pricing'],
  ['form', 'Application forms, filled in', 'Pro', 'Reads the real application form with you and fills in what it can, for you to check and send.', '/pricing'],
];
const offerings = (title, sub) =>
  `<section class="seo-offers" aria-labelledby="offers-title"><h2 id="offers-title">${esc(title)}</h2><p class="seo-offers-sub">${esc(sub)}</p>
        <ul>${OFFERS.map(([k, t, tag, text, href]) => `<li class="${tag === 'Pro' ? 'pro' : 'free'}"><a href="${href}"><span class="seo-offer-glyph">${icon(k)}</span><span class="seo-offer-text"><strong>${esc(t)}</strong><span>${esc(text)}</span></span><em>${esc(tag)}</em></a></li>`).join('')}</ul></section>`;

/** Deadlines still ahead as board rows: the date as a small calendar leaf, then the program, then days left. */
const soonRows = (rows, now) =>
  `<ol class="seo-list seo-soon-list">${rows
    .map((x) => {
      const left = daysLeft(x.deadline, now);
      const [m, dd] = shortDay(x.deadline).split(' ');
      return `<li${left != null && left <= 14 ? ' class="is-soon"' : ''}><a class="seo-row is-dated" href="${x.page}"><span class="seo-leaf" aria-hidden="true"><b>${esc(m)}</b><i>${esc(dd)}</i></span><span class="seo-row-main"><strong class="seo-row-title">${esc(x.name)}</strong><span class="seo-row-meta">${[x.host, placeOf(x)].filter(Boolean).map(esc).join(' · ')}</span></span><span class="seo-row-end"><span class="seo-vh">Apply by <time datetime="${esc(x.deadline)}">${esc(day(x.deadline))}</time>, </span>${esc(leftText(left))}</span></a></li>`;
    })
    .join('')}</ol>`;

/** On list pages: what Internium does with the list: after the deadlines where there are some, else before the list. */
const OFFER_HERE = '<!--offer-->';
const offerBand = () => `<section class="seo-offer" aria-label="What ${SITE} does for you">
      <div class="seo-offer-card"><span class="seo-offer-glyph">${icon('check')}</span><strong>Save and track, free</strong><span>Save any program. Each becomes an application with its steps, deadline and reminders.</span></div>
      <div class="seo-offer-card"><span class="seo-offer-glyph">${icon('mail')}</span><strong>Email the director, free</strong><span>Open any program below: its page writes your first email to the person who runs it.</span></div>
      <a class="seo-offer-card pro" href="/pricing"><span class="seo-offer-glyph">${icon('pen')}</span><strong>Apply with AI, Pro</strong><span>Your statement and emails drafted from your résumé, and application forms filled in with you.</span></a>
    </section>`;

/** The deadline as a dial: days left in thin numerals, ember at 14 days or fewer. */
function deadlineTile(r, { left, year, own, nsf }) {
  if (r.deadline) {
    const soon = left <= 14;
    return `<div class="seo-glance-tile is-deadline${soon ? ' is-soon' : ''}"><div class="seo-dial">${ring(Math.min(1, Math.max(0.04, left / 90)))}<strong class="seo-dial-n">${left > 0 ? left : '0'}</strong></div><div class="seo-tile-text"><span class="ds-eyebrow">Deadline</span><strong><time datetime="${esc(r.deadline)}">${esc(day(r.deadline))}</time></strong><small>${left > 0 ? `${left} ${left === 1 ? 'day' : 'days'} left` : 'Today'}</small></div></div>`;
  }
  const [value, note, cls] = r.closed
    ? [`Closed for ${year}`, esc(r.closed), 'is-closed']
    : r.review
      ? [`Reviews start ${esc(day(r.review))}`, 'No closing date on its page: earlier is better', 'is-rolling']
      : r.lastDeadline
        ? [`${year} date not posted yet`, `Last round closed ${esc(day(r.lastDeadline))}`, 'is-unknown']
        : ['January to March', own ? `Typical for ${nsf ? 'REUs' : 'summer programs'}; see its page for this year` : `Typical for ${nsf ? 'REUs' : 'summer programs'}; not in the record yet`, 'is-unknown'];
  return `<div class="seo-glance-tile is-deadline ${cls}"><div class="seo-dial">${ring(0, 'is-empty')}<strong class="seo-dial-n">${cls === 'is-closed' ? '0' : '?'}</strong></div><div class="seo-tile-text"><span class="ds-eyebrow">Deadline</span><strong>${value}</strong><small>${note}</small></div></div>`;
}
/** Pay: the amount in thin numerals when the program's page states one, otherwise what is known. */
function payTile(r, nsf) {
  const amount = String(r.stipend || '').match(/\$[\d,]+(?:\.\d\d)?/);
  if (amount) {
    const rest = String(r.stipend).replace(amount[0], '').replace(/^\s*[-–,:]?\s*/, '').trim();
    return `<div class="seo-glance-tile is-pay"><span class="ds-eyebrow">Pay</span><strong class="seo-pay-n">${esc(amount[0])}</strong><small>${esc(rest || 'stipend')} · from the program’s page</small></div>`;
  }
  if (r.stipend) return `<div class="seo-glance-tile is-pay"><span class="ds-eyebrow">Pay</span><strong>${esc(r.stipend)}</strong><small>From the program’s page</small></div>`;
  return `<div class="seo-glance-tile is-pay is-unknown"><span class="ds-eyebrow">Pay</span><strong>${nsf ? 'Paid stipend' : 'Often paid'}</strong><small>${nsf ? 'Amount not stated; many sites add housing and travel' : 'Check the program’s page'}</small></div>`;
}

function programPages(d) {
  const { year } = d;
  const pages = {};
  const school = (r) => cleanSchool(r.institution);
  const group = (rows, key) => {
    const m = new Map();
    for (const r of rows) m.set(key(r), [...(m.get(key(r)) || []), r]);
    return m;
  };
  const all = [...d.reu, ...d.health];
  const atSchool = group(all, school);
  const inState = { reu: group(d.reu, (r) => r.state), health: group(d.health, (r) => r.state) };
  const dim = { reu: d.reu.map(programXY), health: d.health.map(programXY) };
  for (const r of all) {
    const path = programPath(r);
    if (!path || pages[path]) continue;
    const nsf = r.source === 'nsf-reu';
    const name = cleanProgram(r.title);
    const host = school(r);
    const place = placeOf(r);
    const state = stateName(r.state);
    const own = ownSite(r);
    const record = httpUrl(r.awardUrl) || httpUrl(r.url);
    const about = programAbout(r);
    const fields = nsf ? fieldsOf(r).filter(([s]) => d.reuCounts[s] >= MIN_ENTRIES) : [];
    const statePage = nsf && state && (inState.reu.get(r.state) || []).length ? `/reu-programs/in/${stateSlug(r.state)}` : '';
    const kind = nsf ? 'REU' : 'program';
    const named = name.toLowerCase().includes(host.toLowerCase()) ? name : `${name}, ${host}`;
    const others = (atSchool.get(host) || []).filter((x) => x !== r);
    const nearby = ((nsf ? inState.reu : inState.health).get(r.state) || []).filter((x) => x !== r && !others.includes(x));
    const sameField = nsf && fields.length ? nearby.filter((x) => inField(x, fields[0][1].re)) : [];
    const more = (sameField.length >= 3 ? sameField : nearby).slice(0, 8);
    const lead = r.pi ? `Led by ${r.pi}.` : '';
    const find = `${name} ${host} ${nsf ? 'REU' : 'undergraduate program'}`;
    const topic = fields.length ? fields[0][1].name : '';
    const left = r.deadline ? daysLeft(r.deadline, d.now) : null;
    const likeThis = nsf && fields.length ? `${fields[0][1].name} summer research for undergraduates` : 'summer research for undergraduates';
    const award = String(r.id || '').split(':').pop();
    const agency = nsf ? 'National Science Foundation' : 'National Institutes of Health';
    const recordName = `${nsf ? 'NSF award' : 'NIH grant'}${award ? ` ${award}` : ''}`;
    // About: the first two sentences up front, the rest a click away (still on the page for search engines).
    const sentences = about.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [];
    const opening = sentences.slice(0, 2).join('').trim();
    const rest = sentences.slice(2).join('').trim();
    const readOn = r.siteChecked ? day(r.siteChecked) : '';
    // The same subject, with a deadline still ahead: what to apply to next. Otherwise the next deadlines anywhere.
    const ahead = d.soon.filter((x) => x.page && x.page !== path && fields.length && x.pages.includes(fields[0][0])).slice(0, 5);
    const soonest = ahead.length ? ahead : nsf ? d.soon.filter((x) => x.page && x.page !== path).slice(0, 5) : [];
    const pin = programXY(r);
    // The short name (before a grant title's colon) is what a person would write in an email.
    const short = titleParts(name).find(([k]) => k === 'main')[1];
    const save = saveData(r);
    const status = r.deadline ? (left > 0 ? `${left} ${left === 1 ? 'day' : 'days'} left` : 'Closes today') : r.closed ? `Closed for ${year}` : 'No date posted yet';
    pages[path] = {
      // A name that already says REU or names the school doesn't need either said twice.
      title: nsf && !/\bREUs?\b/i.test(name) && named !== name ? `${host} REU: ${name}` : nsf && !/\bREUs?\b|research experiences? for undergraduates/i.test(name) ? `${name} REU` : named,
      description: `${named}: ${nsf ? 'a paid NSF REU summer research program for undergraduates' : 'an NIH-funded research program that takes undergraduates'}${place ? ` in ${place}` : ''}.${r.deadline ? ` Apply by ${day(r.deadline)}.` : ''}${r.stipend ? ` ${r.stipend}.` : ''}${own ? ' Official page, what students work on, who can apply and how.' : ' What students work on, who leads it, who can apply and how.'}`.slice(0, 300),
      h1: named,
      h1Html: programTitle(name, host, named),
      kicker: [nsf ? 'NSF REU' : 'NIH-funded', nsf ? 'Paid' : '', `Summer ${year}`, place],
      lead: `${nsf ? 'A paid summer research program for undergraduates (an NSF REU site)' : 'A research education program funded by the National Institutes of Health'} at ${host}${place ? ` in ${place}` : ''}. ${lead}`,
      crumbs: nsf ? [['/reu-programs', 'REU programs'], ...(statePage ? [[statePage, state]] : [])] : [['/summer-research-programs/pre-med', 'Pre-med programs']],
      // A record with almost nothing to say isn't worth a search result of its own.
      entries: about.length >= 150 ? Infinity : 0,
      live: true,
      program: true,
      // The card: where, when, how much, and the two things to press. Sticky beside the file on desktop.
      aside: `<aside class="seo-card" aria-label="At a glance">
        ${pin ? `<figure class="seo-where">${nightMap({ kind: 'program', dim: nsf ? dim.reu : dim.health, pin })}<figcaption><span class="ds-eyebrow">Where</span><strong>${esc(place || host)}</strong><span>${esc(host)}</span></figcaption></figure>` : ''}
        <div class="seo-glance">
          ${deadlineTile(r, { left, year, own, nsf })}
          ${payTile(r, nsf)}
          ${pin ? '' : `<div class="seo-glance-tile is-where"><span class="ds-eyebrow">Where</span><strong>${esc(place || host)}</strong><small>${esc(host)}</small></div>`}
        </div>
        <div class="seo-actions">${own ? `<a class="button block" href="${esc(own)}" target="_blank" rel="noopener" data-official>Open the official page ${icon('ext')}</a>` : ''}<button class="button block${own ? ' ghost' : ''}" type="button" data-save="${save}">${r.deadline ? 'Save with its deadline' : 'Save to my list'}</button>
          <p class="seo-actions-row">${r.deadline ? `<button class="button quiet small" type="button" data-calendar="${esc(JSON.stringify({ id: r.id, date: r.deadline, title: `Deadline: ${named}`, details: own }))}">${icon('cal')}Add to my calendar</button>` : ''}<a class="button quiet small" href="${esc(searchHref(likeThis, 'research'))}">${icon('search')}Find programs like this</a></p></div>
        <p class="seo-read">${own && readOn ? `${r.siteNote ? `${esc(r.siteNote)} ` : ''}We last read the program’s own page on ${esc(readOn)}. Dates and pay can change, so confirm them there.` : `From the ${agency} record${d.researchChecked ? `, updated ${esc(d.researchChecked)}` : ''}. Confirm dates on the program’s own page.`}</p>
      </aside>`,
      // On phones, once the card has scrolled away: the days left and Save, always under the thumb.
      dock: `<div class="seo-dock" data-dock><p class="seo-dock-info"><strong>${esc(status)}</strong><span>${esc(short)}</span></p><button class="button ghost small" type="button" data-save="${save}">Save</button>${own ? `<a class="button small" href="${esc(own)}" target="_blank" rel="noopener" data-official>Official page</a>` : ''}</div>`,
      body: `<section class="seo-file ds-paper" aria-labelledby="file-title">
          <header class="seo-file-head"><p class="seo-file-tab">Program file${award ? ` · ${esc(recordName)}` : ''}</p><h2 id="file-title">What we could verify</h2><p>Each line says where it came from. What we couldn’t check is marked as not known.</p></header>
          ${facts([
            ['Deadline', r.deadline ? `<strong><time datetime="${esc(r.deadline)}">${esc(day(r.deadline))}</time></strong> for summer ${year}.` : r.closed ? esc(r.closed) : r.review ? `No closing date on its page. Reviews start ${esc(day(r.review))}.` : own ? `${r.lastDeadline ? `This year’s date wasn’t posted when we looked. The last round closed ${esc(day(r.lastDeadline))}.` : 'See the program’s own page.'} Most REU deadlines fall between January and March ${year}.` : nsf ? `Not in the award record. Most REU deadlines fall between January and March ${year}, so check soon.` : 'Not in the grant record. Structured summer programs usually close between January and March.', r.deadline || r.closed || r.review ? `Read on the program’s own page${readOn ? ` on ${esc(readOn)}` : ''}. Confirm it there.` : '', !(r.deadline || r.closed || r.review)],
            ['Pay', r.stipend ? esc(r.stipend) : nsf ? 'NSF REU sites pay a stipend, and many also cover housing and travel. This site sets its own amounts.' : 'Many NIH-funded programs pay a stipend. Check this program’s page.', r.stipend ? 'From the program’s own page' : nsf ? 'NSF’s rules for REU sites' : '', !r.stipend],
            ['Who can apply', nsf ? 'Undergraduates. Students paid from NSF’s REU funds must be US citizens, US nationals or permanent residents; a few sites fund other students separately.' : 'Each program sets this. Some serve only certain schools, regions or groups of students, so read its page first.', nsf ? 'NSF’s rules for REU sites' : ''],
            ['Official page', own ? ext(own, `${short} at ${host}`) : 'Not in the record.', own ? (readOn ? `Read on ${esc(readOn)}` : '') : '', !own],
            ['Host', esc(host), esc(recordName)],
            ['Where', esc(place), esc(recordName)],
            ['Led by', esc(r.pi || ''), esc(recordName)],
            ['Funding on record', monthYear(r.start) && monthYear(r.end) ? `${esc(monthYear(r.start))} to ${esc(monthYear(r.end))}. Current funding is a strong sign the program is running, not a promise it takes students this summer.` : '', record ? ext(record, recordName) : esc(recordName)],
            ['Housing and travel', nsf ? 'Not in our records. Many REU sites cover them; the program’s page says.' : '', '', true],
            ['Field', fields.map(([s, f]) => `<a href="/reu-programs/${s}">${esc(f.label)}</a>`).join(', ')],
          ])}
          ${about ? `<h2>What students work on</h2><p class="seo-about">${esc(opening)}</p>${rest ? `<details class="seo-more"><summary>Read the full summary</summary><p>${esc(rest)}</p></details>` : ''}<p class="fine">From the ${agency} record for this grant${record ? ` (${ext(record, 'open the record')})` : ''}. It describes the whole grant, so this summer’s projects may differ.</p>` : ''}
        </section>
        ${soonest.length ? `<section class="seo-soon" aria-labelledby="soon-title"><div class="seo-sec-head"><h2 id="soon-title">${ahead.length ? `Closing soon in ${esc(fields[0][1].name)}` : 'Closing soon'}</h2>${ahead.length ? `<a href="/reu-programs/${fields[0][0]}">All ${esc(fields[0][1].name)} REU programs</a>` : '<a href="/reu-programs">All REU programs</a>'}</div>${soonRows(soonest, d.now)}<p class="seo-receipt">Deadlines read from each program’s own page. Confirm there before you plan.</p></section>` : ''}
        ${draftBox({ r, name: short, host, topic, year, find })}
        ${checkBand(short)}
        ${offerings(`Everything else ${SITE} does for you`, 'Free to start. Pro when you’re applying.')}
        ${proBand({ now: d.now, left, what: '' })}
        <section class="seo-how"><h2>How to apply</h2>
        <ol class="seo-steps"><li><strong>Open the program’s own page.</strong> ${own ? `${ext(own, `${short} at ${host}`)}.` : `The grant record doesn’t give its web address. ${ext(webSearch(find), `Search the web for “${find}”`)}${nsf ? `, or look for it on ${ext('https://etap.nsf.gov/', 'ETAP')}, the application site many REU programs share` : ''}.`}</li>
        <li><strong>Check this year’s details.</strong> Dates, who can apply, the stipend and housing, and what to send. ${nsf ? 'Most sites ask for a transcript, a short statement and one or two letters.' : 'Some programs are only for students at certain schools.'}</li>
        <li><strong>Ask for letters early.</strong> Give each professor at least three weeks, your transcript and a few lines on why this program.</li>
        <li><strong>Write the statement for this ${kind}.</strong> Name the project or mentor you’d choose and one thing you’d bring to it. A general statement sent everywhere reads like one.</li></ol></section>
        ${others.length ? `<section class="seo-near"><h2>More programs at ${esc(host)}</h2>${programList(others.slice(0, 6))}</section>` : ''}
        ${more.length ? `<section class="seo-near"><h2>${sameField.length >= 3 ? `More ${esc(fields[0][1].name)} programs in ${esc(state)}` : `More ${nsf ? 'REU programs' : 'NIH-funded programs'} in ${esc(state || 'this state')}`}</h2>${programList(more.slice(0, 6))}${statePage ? `<p class="seo-more-link"><a href="${statePage}">All REU programs in ${esc(state)}</a></p>` : ''}</section>` : ''}
        <aside class="seo-band"><div><p class="ds-eyebrow">Don’t stop at one</p><h2>Each site takes a small group. Apply to several.</h2><p>Search ${nsf ? 'REUs' : 'research programs'} and newly funded labs by topic and place, save the ones you like, and keep your deadlines in one list. Free.</p></div>
        ${searchBox({ q: likeThis, type: 'research' }, 'seo-q-more')}</aside>
        ${links(nsf ? 'reu' : 'premed', 'email', 'research', 'tracker')}`,
    };
  }
  return pages;
}

// ---- By state: research programs and internships --------------------------------------------------------

function statePages(d) {
  const { year } = d;
  const pages = {};
  const { soon } = d;
  const reuStates = [...new Set(d.reu.map((r) => r.state))].filter((s) => stateName(s)).sort((a, b) => stateName(a).localeCompare(stateName(b)));
  const count = (s) => d.reu.filter((r) => r.state === s).length;
  const others = (current) => `<p class="seo-inline">${reuStates.filter((s) => s !== current && count(s) >= MIN_ENTRIES).map((s) => `<a href="/reu-programs/in/${stateSlug(s)}">${esc(stateName(s))}</a>`).join('')}</p>`;
  for (const code of reuStates) {
    const State = stateName(code);
    const list = d.reu.filter((r) => r.state === code);
    const left = new Set(list);
    const groups = BROAD_FIELDS.map(([slug, f]) => {
      const rows = [...left].filter((r) => inField(r, f.re));
      rows.forEach((r) => left.delete(r));
      return [slug, f.label, rows];
    }).filter(([, , rows]) => rows.length);
    if (left.size) groups.push(['other', 'Other fields', [...left]]);
    const schools = [...new Set(list.map((r) => cleanSchool(r.institution)))];
    const dates = soon.filter((r) => r.state === code);
    const health = d.health.filter((r) => r.state === code);
    const jobs = d.stateJobs.get(code) || [];
    pages[`/reu-programs/in/${stateSlug(code)}`] = {
      title: `REU Programs in ${State} (Summer ${year})`,
      description: `${list.length} NSF REU programs in ${State} with funding on record through summer ${year}: paid summer research for undergraduates at ${schools.slice(0, 3).join(', ')}${schools.length > 3 ? ' and more' : ''}, by field.`,
      h1: `REU programs in ${State}, summer ${year}`,
      search: { q: `summer research for undergraduates in ${State}`, type: 'research' },
      offer: true,
      lead: `${list.length} paid summer research ${list.length === 1 ? 'program' : 'programs'} for undergraduates at ${schools.length} ${schools.length === 1 ? 'school or lab' : 'schools and labs'} in ${State}, from National Science Foundation records that show funding into summer ${year}. ${d.researchChecked ? `Records last updated ${d.researchChecked}.` : ''}`,
      crumbs: [['/reu-programs', 'REU programs']],
      entries: list.length,
      live: true,
      stats: [[list.length, list.length === 1 ? 'program' : 'programs'], [schools.length, schools.length === 1 ? 'school or lab' : 'schools and labs'], [dates.length, 'deadlines checked']],
      map: heroMap({ kind: 'program', lit: list.map(programXY), dim: d.reu.map(programXY) }, `Each bright light is a program in ${State}, placed at its city.`),
      body: `${dates.length ? `<h2>Deadlines we checked in ${esc(State)}</h2><p>Read from each program’s own page${d.curatedChecked ? ` on ${esc(d.curatedChecked)}` : ''}. Confirm before you plan around one.</p>${deadlineTables(dates, d.now)}${OFFER_HERE}` : ''}
        <nav class="seo-jump" aria-label="Fields">${groups.map(([slug, label, rows]) => `<a href="#${slug}">${esc(label)} <span>${rows.length}</span></a>`).join('')}</nav>
        ${groups.map(([slug, label, rows]) => `<h2 id="${slug}">${esc(label)}</h2>${programList(rows)}`).join('')}
        <h2>Applying from ${esc(State)}, or to it</h2>
        <ul><li><strong>You don’t have to live in ${esc(State)}.</strong> REU sites take students from across the country, and many prefer students whose own colleges have little research.</li>
        <li><strong>Most deadlines fall between January and March ${year}.</strong> Each program’s page here says what we know; the program’s own site has this year’s date.</li>
        <li><strong>Housing and travel.</strong> Many sites cover them on top of the stipend. Check before you rule out a program far from home.</li></ul>
        <p><a href="/reu-programs">How REU programs work, who can apply and how</a>.</p>
        ${health.length || jobs.length >= MIN_ENTRIES ? `<h2>Also in ${esc(State)}</h2><ul>${health.length ? `<li><a href="/summer-research-programs/pre-med#in-${stateSlug(code)}">${health.length} NIH-funded biomedical ${health.length === 1 ? 'program' : 'programs'} in ${esc(State)}</a>, for pre-med and health students.</li>` : ''}${jobs.length >= MIN_ENTRIES ? `<li><a href="/internships/in/${stateSlug(code)}">${jobs.length} open internships in ${esc(State)}</a> from company job boards.</li>` : ''}</ul>` : ''}
        <h2>Other states</h2>${others(code)}
        ${cta({ title: `Labs near you in ${State}`, text: 'Not every summer in a lab is an REU. Internium also lists professors with new grants, who often need help and rarely advertise it. Search by topic and distance, free.', href: searchHref(`research in ${State}`, 'research'), button: 'Search research' })}
        ${links('reu', 'email', 'research', 'tracker')}`,
    };
  }

  const jobStates = [...d.stateJobs].filter(([s]) => stateName(s)).sort((a, b) => stateName(a[0]).localeCompare(stateName(b[0])));
  const jobLinks = (current) => `<p class="seo-inline">${jobStates.filter(([s, rows]) => s !== current && rows.length >= MIN_ENTRIES).map(([s]) => `<a href="/internships/in/${stateSlug(s)}">${esc(stateName(s))}</a>`).join('')}</p>`;
  const summerRe = new RegExp(`summer\\D*${year}|${year}\\D*summer`, 'i');
  for (const [code, list] of jobStates) {
    const State = stateName(code);
    const cities = new Map();
    for (const j of list) for (const c of new Set(j.places.filter((p) => p.state === code && p.city).map((p) => p.city))) cities.set(c, [...(cities.get(c) || []), j]);
    const top = [...cities].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    const shown = top.filter(([, rows], i) => i < 12 && rows.length >= 2);
    const inShown = new Set(shown.flatMap(([, rows]) => rows));
    const rest = list.filter((j) => !inShown.has(j));
    const summer = list.filter((j) => summerRe.test(`${j.season} ${j.title}`)).length;
    const companies = new Set(list.map((j) => j.company)).size;
    const reuHere = count(code);
    pages[`/internships/in/${stateSlug(code)}`] = {
      title: `Internships in ${State} for College Students (${year})`,
      description: `${list.length} open internships in ${State} for undergraduates${shown.length ? `, in ${shown.slice(0, 3).map(([c]) => c).join(', ')} and more` : ''}. Read from company job boards every night, with direct links to apply.`,
      h1: `Internships in ${State} for college students`,
      search: { q: `internships in ${State}` },
      lead: `${list.length} open ${list.length === 1 ? 'role' : 'roles'} at ${companies} ${companies === 1 ? 'employer' : 'employers'} in ${State}${summer ? `, ${summer} of them for summer ${year}` : ''}, read straight from company job boards. ${d.checked ? `Last checked ${d.checked}.` : ''}`,
      crumbs: [['/summer-internships', 'Internships'], ['/internships-near-me', 'Near me']],
      entries: list.length,
      live: true,
      stats: [[list.length, list.length === 1 ? 'open role' : 'open roles'], [companies, companies === 1 ? 'employer' : 'employers'], [cities.size, cities.size === 1 ? 'city' : 'cities']],
      map: heroMap({ kind: 'intern', lit: list.flatMap((j) => j.places.filter((p) => p.state === code).map((p) => xy(p.city, p.state))).filter(Boolean), dim: d.jobs.flatMap(jobXYs) }, `Each bright light is a role in ${State}, placed at its city.`),
      body: `${shown.length ? `<nav class="seo-jump" aria-label="Cities">${shown.map(([c, rows]) => `<a href="#${slugify(c)}">${esc(c)} <span>${rows.length}</span></a>`).join('')}</nav>` : ''}
        ${shown.map(([c, rows]) => `<h2 id="${slugify(c)}">Internships in ${esc(c)}, ${esc(code)}</h2>${jobList(rows.slice(0, 30))}${rows.length > 30 ? `<p>Showing the newest 30 of ${rows.length}. <a href="${esc(searchHref(`internships in ${c}, ${code}`))}">See all in ${esc(c)}</a>.</p>` : ''}`).join('')}
        ${rest.length ? `<h2>${shown.length ? `Elsewhere in ${esc(State)}` : 'Open roles'}</h2>${jobList(rest.slice(0, 40))}` : ''}
        <h2>What this list is, and isn’t</h2>
        <p>These come from the company job boards we read every night, mostly technology, engineering and finance employers. Hospitals, city offices, labs and small firms in ${esc(State)} rarely post on boards like these, so a short list here doesn’t mean a short list in real life. We leave out roles whose titles ask for a graduate degree.</p>
        ${cta({ title: `Find the ones nobody posts in ${State}`, text: 'Tell Local Scout what you want and your city. It searches the websites of hospitals, labs, companies and city offices near you and points out places worth emailing. Free with an account.', button: 'Scout my city' })}
        ${reuHere ? `<h2>Research instead?</h2><p><a href="/reu-programs/in/${stateSlug(code)}">${reuHere} paid REU summer research ${reuHere === 1 ? 'program' : 'programs'} in ${esc(State)}</a>.</p>` : ''}
        <h2>Other states</h2>${jobLinks(code)}
        ${links('nearMe', 'internships', 'noExperience', 'tracker')}`,
    };
  }
  return pages;
}

// ---- The HTML around every page ----------------------------------------------------------------------

const NAV = [
  ['/summer-internships', 'Internships'],
  ['/reu-programs', 'Research'],
  ['/resume-check', 'Résumé<span class="seo-wide"> check</span>'],
  ['/guides', 'Guides'],
  ['/pricing', 'Pricing'],
];

// Google cuts titles at about 60 characters and shows the site's name above them anyway, so the phrase comes first.
const fullTitle = (t) => (t.length + SITE.length + 3 <= 60 ? `${t} | ${SITE}` : t);

export function layout(path, page, { origin, updated }) {
  const url = `${origin}${path}`;
  const crumbs = [['/', SITE], ...(page.crumbs || (path === '/guides' ? [] : [['/guides', 'Guides']])), [path, page.h1]];
  const modified = isoDay(page.live ? updated : page.modified);
  const data = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([href, name], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${origin}${href}` })),
    },
  ];
  if (page.article)
    data.push({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: page.h1,
      description: page.description,
      image: `${origin}/og.png?v=2`,
      datePublished: page.published,
      dateModified: page.modified,
      author: { '@type': 'Organization', name: SITE, url: `${origin}/` },
      publisher: { '@type': 'Organization', name: SITE, url: `${origin}/`, logo: `${origin}/icon-512.png?v=2` },
      mainEntityOfPage: url,
    });
  const section = RESEARCH_PATH.test(path) ? '/reu-programs' : path === '/summer-internships' || path.startsWith('/internships/') ? '/summer-internships' : '/guides';
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${esc(fullTitle(page.title))}</title>
    <meta name="description" content="${esc(page.description)}" />
    ${(page.entries ?? 0) < MIN_ENTRIES ? '<meta name="robots" content="noindex, follow" />' : '<meta name="robots" content="index, follow, max-image-preview:large" />'}
    <link rel="canonical" href="${esc(url)}" />
    <meta property="og:site_name" content="${SITE}" />
    <meta property="og:title" content="${esc(page.title)}" />
    <meta property="og:description" content="${esc(page.description)}" />
    <meta property="og:url" content="${esc(url)}" />
    <meta property="og:image" content="${esc(origin)}/og.png?v=2" />
    <meta property="og:type" content="${page.article ? 'article' : 'website'}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="theme-color" content="#0a0b0e" />
    <link rel="icon" href="/favicon.ico?v=2" sizes="48x48" />
    <link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml" />
    <link rel="icon" href="/icon-192.png?v=2" type="image/png" sizes="192x192" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2" />
    <link rel="preload" href="/fonts/geist-latin-variable.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/style.css" />
    <link rel="stylesheet" href="/ds.css" />
    <link rel="stylesheet" href="/seo.css" />
    <link rel="stylesheet" href="/craft.css" />
    <script type="module" src="/js/site.js"></script>
    <script type="module" src="/js/seo-page.js"></script>
    ${data.map(jsonLd).join('\n    ')}
  </head>
  <body class="site-page seo${page.program ? ' seo-is-program' : ''}${page.article ? ' seo-is-article' : ''}">
    <a class="skip-link" href="#main">Skip to content</a>
    <a class="offer-bar" href="/#plans/trial" hidden><strong>Try Pro free for 3 days.</strong> Then $19.99 a month. Cancel anytime. <span>Start free trial</span></a>
    <header class="site-header">
      <a class="brand" href="/" aria-label="${SITE} home"><span class="brand-mark" aria-hidden="true"></span><span>${SITE}</span></a>
      <nav aria-label="Site">${NAV.map(([h, t]) => `<a href="${h}"${h === section ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
      <div class="account"><a class="button small" href="/">Open<span class="seo-wide"> ${SITE}</span></a></div>
    </header>
    <main class="seo-page${page.program ? ' seo-program' : ''}${page.map ? ' has-map' : ''}" id="main" tabindex="-1">
      ${page.article ? '<article class="seo-sheet ds-paper">' : ''}
      <header class="seo-hero">
        <div class="seo-hero-text">
          <nav class="seo-crumbs" aria-label="Breadcrumb">${crumbs.slice(0, -1).map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join('<span aria-hidden="true">/</span>')}</nav>
          ${page.kicker ? `<p class="seo-kicker">${page.kicker.filter(Boolean).map((k) => `<span>${esc(k)}</span>`).join('')}</p>` : ''}
          ${page.h1Html || `<h1${page.h1.length > 46 ? ' class="seo-h1-long"' : ''}>${esc(page.h1)}</h1>`}
          <p class="seo-lead">${esc(page.lead.trim())}</p>
          ${page.search ? searchBox(page.search) : ''}
          ${page.stats?.some(([n]) => n > 0) ? `<p class="seo-stats">${page.stats.filter(([n]) => n > 0).map(([n, label]) => `<span><strong>${esc(n.toLocaleString('en-US'))}</strong> ${esc(label)}</span>`).join('')}</p>` : ''}
          ${modified && !page.live ? `<p class="fine seo-updated">Updated <time datetime="${modified}">${esc(day(modified))}</time></p>` : ''}
        </div>
        ${page.map || ''}
      </header>
      ${page.aside || ''}
      ${page.offer && !page.body.includes(OFFER_HERE) ? offerBand() : ''}
      <div class="seo-body">${page.body.replace(OFFER_HERE, () => (page.offer ? offerBand() : ''))}</div>
      ${page.article ? `</article>${page.after || ''}` : ''}
      ${page.program ? '' : checkBand('')}
      <p class="fine seo-note">${SITE} isn’t affiliated with the employers, schools or agencies listed here. Confirm dates, pay and eligibility on the official page before you apply.</p>
      ${page.dock || ''}
    </main>
    <footer class="site-footer">
      <div class="seo-foot-brand"><span>${SITE}</span><p>Every light is a real opening.</p></div>
      <nav aria-label="More"><a href="/summer-internships">Internships</a><a href="/reu-programs">REU programs</a><a href="/guides">Guides</a><a href="/resume-check">Free résumé check</a><a href="/pricing">Pricing</a><a href="/schools">For schools</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="mailto:support@internium.app">Contact</a></nav>
    </footer>
  </body>
</html>
`;
}

const STATIC_PAGES = ['/', '/resume-check', '/about', '/pricing', '/schools', '/terms', '/privacy', '/subscriptions'];

export function createSeo({ catalog, research, clock = () => Date.now(), curatedFile = new URL('../data/programs.json', import.meta.url) } = {}) {
  let curated = null;
  let cache = { key: '', pages: null, updated: '' };

  async function build() {
    curated ||= await readFile(curatedFile, 'utf8').then(JSON.parse).catch(() => ({ checked: '', reu: [], highSchool: [] }));
    curated.reu ||= [];
    curated.highSchool ||= [];
    curated.premed ||= [];
    const [c, r] = await Promise.all([catalog?.all?.(), research?.all?.()].map((p) => Promise.resolve(p).catch(() => null)));
    const now = clock();
    const key = `${c?.generatedAt}|${r?.generatedAt}|${isoDay(now)}`;
    if (cache.key === key) return cache;
    const year = targetSummer(now);
    const jobs = openInternships(c, now);
    // Hand-checked rows that name their award add the program's own site, deadline and stipend.
    const checked = new Map(stillOpen(curated.reu, now).filter((x) => x.award).map((x) => [String(x.award), x]));
    const reu = reuPrograms(r, year).map((p) => {
      const x = checked.get(String(p.id).split(':').pop());
      return x ? { ...p, site: x.url, deadline: x.deadline || '', stipend: x.stipend || p.stipend || '', siteChecked: curated.checked, closed: '', review: '' } : p;
    });
    const stateJobs = new Map();
    for (const j of jobs) for (const st of new Set(j.places.map((p) => p.state).filter(Boolean))) stateJobs.set(st, [...(stateJobs.get(st) || []), j]);
    const d = {
      now,
      year,
      curated,
      jobs,
      boards: Number(c?.boardsOk) || 0,
      checked: day(c?.generatedAt || ''),
      reu,
      health: healthPrograms(r, year),
      researchChecked: day(r?.generatedAt || ''),
      curatedChecked: day(curated.checked),
      stateJobs,
      soon: upcoming(reu, curated, now),
      fieldCounts: Object.fromEntries(Object.entries({ ...INTERNSHIP_FIELDS, ...SPECIALTIES }).map(([s, f]) => [s, jobs.filter((j) => f.test(j.title)).length])),
      reuCounts: Object.fromEntries(Object.entries(REU_FIELDS).map(([s, f]) => [s, reu.filter((x) => inField(x, f.re)).length])),
    };
    const pages = { ...programPages(d), ...statePages(d), ...internshipPages(d), ...researchPages(d), ...highSchoolPage(d), ...guidePages(), ...hubPage(d) };
    const stamp = (path) => (RESEARCH_PATH.test(path) ? r?.generatedAt : c?.generatedAt) || '';
    cache = { key, pages, stamp };
    return cache;
  }

  return {
    /** The page's HTML, or null when this address isn't one of ours. */
    async render(path, origin) {
      const { pages, stamp } = await build();
      return Object.hasOwn(pages, path) ? layout(path, pages[path], { origin, updated: stamp(path) }) : null;
    },
    /** sitemap.xml: every public page worth indexing, with a real "last changed" date where we have one. */
    async sitemap(origin) {
      const { pages, stamp } = await build();
      const rows = [
        ...STATIC_PAGES.map((path) => ({ path, mod: '' })),
        ...Object.entries(pages)
          .filter(([, p]) => p.entries >= MIN_ENTRIES)
          .map(([path, p]) => ({ path, mod: isoDay(p.live ? stamp(path) : p.modified) })),
      ];
      return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows
        .map(({ path, mod }) => `  <url><loc>${esc(origin + path)}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ''}</url>`)
        .join('\n')}\n</urlset>\n`;
    },
  };
}
