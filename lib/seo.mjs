// Public pages for people arriving from a search engine: live internship lists, summer research
// programs and guides. Rendered on the server (no JavaScript needed to read them) from the same
// catalogs the app searches, so they stay current without anyone editing them.
//
// Rules: every page must be useful on its own and show something the others don't. No city pages
// that only swap the name, no invented openings or numbers, and a list page with too few real
// entries is left out of the sitemap and marked noindex until it has enough.
import { readFile } from 'node:fs/promises';
import * as field from './fields.mjs';
import { undergradTitle } from './internships.mjs';
import { stateName } from './locations.mjs';
import { GUIDES } from './seo-guides.mjs';

export const MIN_ENTRIES = 8;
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
};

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
const jobRow = (j) =>
  `<li>${ext(httpUrl(j.url), j.title)}<span>${[j.company, where(j), j.season, j.postedAt && day(j.postedAt) && `Posted ${day(j.postedAt)}`].filter(Boolean).map(esc).join(' · ')}</span></li>`;
const jobList = (jobs) => `<ul class="seo-list">${jobs.map(jobRow).join('')}</ul>`;
const programRow = (r) => {
  const url = httpUrl(r.url);
  const own = url && !/^https?:\/\/(www\.)?(nsf\.gov|reporter\.nih\.gov)\//.test(url);
  const record = httpUrl(r.awardUrl) || url;
  const place = [String(r.city || '').replace('Cold Spg Hbr', 'Cold Spring Harbor'), r.state].filter(Boolean).join(', ');
  const name = cleanProgram(r.title);
  return `<li>${own ? ext(url, name) : `<strong>${esc(name)}</strong>`}<span>${[cleanSchool(r.institution), place].filter(Boolean).map(esc).join(' · ')}${r.pi ? ` · Led by ${esc(r.pi)}` : ''}${record ? ` · ${ext(record, r.source === 'nsf-reu' ? 'NSF record' : 'NIH record')}` : ''}</span></li>`;
};
const programList = (rows) => `<ul class="seo-list">${rows.map(programRow).join('')}</ul>`;
const byState = (rows) => {
  const groups = new Map();
  for (const r of rows) {
    const s = stateName(r.state) || r.state || 'Other';
    groups.set(s, [...(groups.get(s) || []), r]);
  }
  return [...groups].sort((a, b) => a[0].localeCompare(b[0]));
};
const stateDetails = (rows) =>
  byState(rows)
    .map(([s, list]) => `<details class="seo-state"><summary>${esc(s)} <span>${list.length}</span></summary>${programList(list)}</details>`)
    .join('');
const cta = ({ title, text, href = '/', button }) =>
  `<aside class="seo-cta"><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div><a class="button light" href="${esc(href)}">${esc(button)}</a></aside>`;
/** Where a phrase opens in the app: Discover, with the words filled in and the search already run. */
export const searchHref = (q, type = 'internship') => `/?${new URLSearchParams({ q, type })}#discover`;
/** The page's own phrase in a search box. Works without JavaScript: the form opens the same address as searchHref. */
const searchBox = ({ q, type = 'internship', placeholder = '' }) =>
  `<form class="seo-search" action="/#discover" method="get" role="search"><label class="visually-hidden" for="seo-q">Search ${type === 'research' ? 'research' : 'internships'}</label><input id="seo-q" name="q" type="search" value="${esc(q)}"${placeholder ? ` placeholder="${esc(placeholder)}"` : ''} maxlength="200" minlength="2" required autocomplete="off" /><input type="hidden" name="type" value="${esc(type)}" /><button class="button" type="submit">Search</button></form>`;
/** The questions people type into Google, answered on the page in plain words. Visible text only: no FAQ markup (see the test). Answers are our own HTML. */
const questions = (items) =>
  `<h2>Common questions</h2><div class="seo-faq">${items.map(([q, a]) => `<section><h3>${esc(q)}</h3><p>${a}</p></section>`).join('')}</div>`;
const linkCards = (items) =>
  `<ul class="seo-cards">${items.map(([href, title, text]) => `<li><a href="${href}"><strong>${esc(title)}</strong><span>${esc(text)}</span></a></li>`).join('')}</ul>`;

const deadlineTable = (rows) =>
  `<div class="seo-table-wrap"><table class="seo-table seo-dates"><thead><tr><th>Deadline</th><th>Program</th><th>Where</th><th>Field</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><td><time datetime="${esc(r.deadline)}">${esc(day(r.deadline))}</time></td><td>${ext(httpUrl(r.url), r.name)}<span>${[r.host, r.stipend].filter(Boolean).map(esc).join(' · ')}</span><span class="seo-small">${esc([r.city, r.state].filter(Boolean).join(', '))}</span></td><td>${esc([r.city, r.state].filter(Boolean).join(', '))}</td><td>${esc(r.field)}</td></tr>`,
    )
    .join('')}</tbody></table></div>`;

/** Hand-checked programs whose deadline hasn't passed; ones without a published date stay listed. */
export function stillOpen(rows, now) {
  const today = isoDay(now);
  return (rows || []).filter((r) => httpUrl(r.url) && (!r.deadline || r.deadline >= today)).sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
}

// ---- The pages -------------------------------------------------------------------------------------

const GUIDE_LINKS = {
  internships: ['/summer-internships', 'Summer internships', 'Open roles for undergraduates, refreshed nightly'],
  nearMe: ['/internships-near-me', 'Internships near me', 'How to find the local ones that never reach the big sites'],
  highSchool: ['/internships-for-high-school-students', 'High school students', 'Free and paid programs, checked one by one'],
  reu: ['/reu-programs', 'REU programs', 'Paid summer research at US universities'],
  premed: ['/summer-research-programs/pre-med', 'Pre-med summer research', 'NIH-funded programs for undergraduates'],
  ai: ['/ai-internship-finder', 'AI internship finder', 'What AI can and can’t do for your search'],
  tracker: ['/internship-application-tracker', 'Application tracker', 'A free tracker, plus a Google Sheets template'],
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
  const pages = {
    '/summer-internships': {
      title: `Summer ${year} Internships for College Students`,
      search: { q: `summer ${year} internships for college students` },
      description: `Open summer ${year} internships for undergraduates in software, engineering, finance, marketing, design and data, checked on company job boards every night.`,
      h1: `Summer ${year} internships, open now`,
      lead: `${summer.length} summer ${year} internships for undergraduates, read straight from company job boards. ${fresh}`,
      entries: summer.length,
      live: true,
      body: `<nav class="seo-jump" aria-label="Fields">${sections.filter((s) => s.list.length).map((s) => `<a href="#${s.slug}">${esc(s.f.label)} <span>${s.list.length}</span></a>`).join('')}</nav>
        ${sections
          .filter((s) => s.list.length)
          .map((s) => `<h2 id="${s.slug}">${esc(s.f.label)}</h2>${jobList(s.list.slice(0, 25))}${d.fieldCounts[s.slug] >= MIN_ENTRIES ? `<p><a href="/internships/${s.slug}">All ${esc(s.f.name)} internships, every season</a></p>` : ''}`)
          .join('')}
        ${other.length ? `<h2>Everything else</h2>${jobList(other.slice(0, 30))}` : ''}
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
      ${stateRows.length ? `<h2>Open roles by state</h2><p>From the company job boards we check every night. ${fresh} A short list for your state says more about which boards we read than about your state.</p>${stateRows.map(([s, list]) => `<details class="seo-state"><summary>${esc(stateName(s))} <span>${list.length}</span></summary>${jobList(list.slice(0, 25))}${list.length > 25 ? `<p>Showing the newest 25 of ${list.length}.</p>` : ''}</details>`).join('')}` : ''}
      ${links('internships', 'noExperience', 'highSchool', 'email')}`,
  };
  return pages;
}

function researchPages(d) {
  const { year, reu, health, researchChecked } = d;
  const soon = stillOpen(d.curated.reu, d.now).filter((r) => r.deadline);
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
      title: `REU Programs Summer ${year}: List by State and Field`,
      description: `${reu.length} NSF REU programs with funding on record through summer ${year}, sorted by state and field, with upcoming deadlines, who can apply and how to apply.`,
      h1: `REU programs for summer ${year}`,
      search: { q: 'summer research programs for undergraduates', type: 'research' },
      lead: `${reu.length} paid summer research programs for undergraduates, taken from National Science Foundation records that show funding into summer ${year}. ${fresh}`,
      entries: reu.length,
      live: true,
      body: `${soon.length ? `<h2>Upcoming deadlines we checked</h2><p>Read from each program’s own page${curatedChecked ? ` on ${esc(curatedChecked)}` : ''}. Dates can change, so confirm before you plan around one.</p>${deadlineTable(soon)}` : ''}
        <h2>By field</h2>${linkCards(Object.entries(REU_FIELDS).filter(([s]) => d.reuCounts[s] >= MIN_ENTRIES).map(([s, f]) => [`/reu-programs/${s}`, f.label, `${d.reuCounts[s]} programs`]))}
        ${facts}
        <h2>By state</h2><p>Funding on record is a strong sign a program is running, but not a promise that it’s taking students this summer. Search the program’s name with the school’s name to find its page and this year’s dates.</p>${stateDetails(reu)}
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
      description: `${list.length} ${f.name} REU programs (REUs) with NSF funding on record through summer ${year}: paid summer research for undergraduates, listed by state, with deadlines and how to apply.`,
      h1: `${Name} REU programs, summer ${year}`,
      lead: `${f.intro} ${list.length} paid summer research programs with NSF funding on record into summer ${year}. ${fresh}`,
      crumbs: [['/reu-programs', 'REU programs']],
      entries: list.length,
      live: true,
      body: `${dates.length ? `<h2>Upcoming deadlines we checked</h2><p>Read from each program’s own page${curatedChecked ? ` on ${esc(curatedChecked)}` : ''}. Confirm before you plan around one.</p>${deadlineTable(dates)}` : ''}
        <h2>Before you apply</h2><p>${esc(f.note)}</p><p>Most deadlines fall between January and March. <a href="/reu-programs">How REU programs work, who can apply and how</a>.</p>
        ${byState(list).map(([s, rows]) => `<h2 class="seo-state-name">${esc(s)}</h2>${programList(rows)}`).join('')}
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
  pages['/summer-research-programs/pre-med'] = {
    title: `Pre-Med Summer Internships and Research Programs ${year}`,
    search: { q: 'pre-med summer research for undergraduates', type: 'research' },
    description: `Pre-med summer internships and research for undergraduates: ${health.length} NIH-funded programs at medical schools and hospitals, plus where to find clinical experience.`,
    h1: `Pre-med summer internships and research programs`,
    lead: `${health.length} biomedical and health programs, taken from National Institutes of Health records that mention undergraduates and show funding into summer ${year}. ${fresh}`,
    crumbs: [['/reu-programs', 'Research programs']],
    entries: health.length,
    live: true,
    body: `<h2>Read this first</h2>
      <ul><li>These are education grants. Most run a summer or year-round program, but some serve only certain schools or regions, and a few are mainly for other students. Check each program’s own page for who can apply.</li>
      <li>Look for pay or a stipend, the weeks you must be on site, and whether housing is included.</li>
      <li>NIH also runs its own summer internship at its campuses. Start at ${ext('https://www.training.nih.gov/', 'the NIH training office')}.</li></ul>
      <h2>If you want clinical experience</h2>
      <p>Lab research and patient contact are different things, and medical schools look for both. For clinical time, ask hospitals about volunteering, scribing and clinical research assistant roles. Those rarely appear on internship sites, so go to each hospital’s volunteer and research pages. <a href="/internships-near-me">How to find local roles</a>.</p>
      <h2>Pre-med internships that aren’t called internships</h2>
      <p>Most useful pre-med summers don’t carry the word “internship”. Look for these titles on hospital, university and health department job pages:</p>
      <ul><li><strong>Clinical research assistant.</strong> Helping a study team screen and enroll patients. Research and patient contact in one role.</li>
      <li><strong>Medical scribe.</strong> Writing notes alongside a doctor. Often paid, with on-the-job training.</li>
      <li><strong>Hospital volunteer.</strong> Applications can take weeks, so apply in the spring for summer.</li>
      <li><strong>Public health intern.</strong> City and county health departments take students for outreach, data and program work.</li></ul>
      <h2>Programs by state</h2>${stateDetails(health)}
      ${questions([
        ['Do medical schools require an internship?', 'No. Medical schools look for clinical experience, service to others and, often, research. An internship is one way to get those, and a summer as a scribe or clinical research assistant counts just as much.'],
        ['Are there paid pre-med summer programs?', `Yes. Many of the research programs listed here pay a stipend, and scribe and research assistant jobs are usually paid. The NIH’s own summer internship at its campuses also pays students: start at ${ext('https://www.training.nih.gov/', 'the NIH training office')}.`],
        [`When should I apply for pre-med summer ${year} programs?`, `Structured programs usually close between January and March ${year}. Hospital jobs and volunteer roles open later, so ask about those in March and April.`],
        ['Can I do research as a pre-med with no experience?', 'Yes. Many professors take students with no lab experience if they ask well and can commit time. <a href="/guides/get-undergraduate-research">How to get into a research lab</a>.'],
      ])}
      ${cta({ title: 'Search hospitals near you', text: 'Local Scout looks through hospital, lab and clinic websites around your city. Free with an account.', button: 'Scout my city' })}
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
    `<li>${ext(httpUrl(r.url), r.name)}<span>${[r.host, r.place].filter(Boolean).map(esc).join(' · ')}</span><span>${[r.who, r.pay, r.deadline ? `Apply by ${day(r.deadline)}` : r.usually ? `Deadline usually in ${r.usually}` : 'Check the page for dates'].filter(Boolean).map(esc).join(' · ')}</span></li>`;
  return {
    '/internships-for-high-school-students': {
      title: `Internships for High School Students (Summer ${d.year})`,
      description: `Free and paid internships and research programs for high school students: medical, engineering, STEM, business and more. Each one checked on its official page.`,
      h1: `Internships and research programs for high school students`,
      lead: `${open.length} programs that are free to attend or pay you. We opened each official page${checked ? ` on ${checked}` : ''} to check who can apply. Nothing here charges tuition.`,
      entries: open.length,
      modified: d.curated.checked,
      body: `${[...groups].filter(([, rows]) => rows.length).map(([g, rows]) => `<h2>${esc(g)}</h2><ul class="seo-list">${rows.map(row).join('')}</ul>`).join('')}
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
  for (const [path, g] of Object.entries(GUIDES)) out[path] = { ...g, entries: Infinity, body: `${g.body}${g.cta ? cta(g.cta) : ''}${links(...g.next)}` };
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
        <h2>How to</h2>${linkCards([k.noExperience, k.email, k.research, k.nearMe, k.tracker, k.ai])}`,
    },
  };
}

// ---- The HTML around every page ----------------------------------------------------------------------

const NAV = [
  ['/summer-internships', 'Internships'],
  ['/reu-programs', 'Research'],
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
      image: `${origin}/og.png`,
      datePublished: page.published,
      dateModified: page.modified,
      author: { '@type': 'Organization', name: SITE, url: `${origin}/` },
      publisher: { '@type': 'Organization', name: SITE, url: `${origin}/`, logo: `${origin}/icon-512.png` },
      mainEntityOfPage: url,
    });
  const section = path.startsWith('/reu') || path.startsWith('/summer-research') ? '/reu-programs' : path === '/summer-internships' || path.startsWith('/internships/') ? '/summer-internships' : '/guides';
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
    <meta property="og:image" content="${esc(origin)}/og.png" />
    <meta property="og:type" content="${page.article ? 'article' : 'website'}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="theme-color" content="#f5f6f9" />
    <link rel="icon" href="/favicon.ico" sizes="48x48" />
    <link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="preload" href="/fonts/geist-latin-variable.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/style.css" />
    <script type="module" src="/js/site.js"></script>
    ${data.map(jsonLd).join('\n    ')}
  </head>
  <body class="site-page seo">
    <a class="offer-bar" href="/pricing" data-until="2027-03-16" hidden><strong>Launch offer:</strong> Pro is $19.99 a month, 20% off, until March 15, 2027. <span>Get Pro</span></a>
    <header class="site-header">
      <a class="brand" href="/" aria-label="${SITE} home"><span class="brand-mark" aria-hidden="true"></span><span>${SITE}</span></a>
      <nav aria-label="Site">${NAV.map(([h, t]) => `<a href="${h}"${h === section ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
      <div class="account"><a class="button small" href="/">Open<span class="seo-wide"> ${SITE}</span></a></div>
    </header>
    <main class="seo-page">
      <nav class="seo-crumbs" aria-label="Breadcrumb">${crumbs.slice(0, -1).map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join('<span aria-hidden="true">/</span>')}</nav>
      <h1>${esc(page.h1)}</h1>
      ${page.search ? searchBox(page.search) : ''}
      <p class="seo-lead">${esc(page.lead.trim())}</p>
      ${modified && !page.live ? `<p class="fine">Updated <time datetime="${modified}">${esc(day(modified))}</time></p>` : ''}
      <div class="seo-body">${page.body}</div>
      <p class="fine seo-note">${SITE} isn’t affiliated with the employers, schools or agencies listed here. Confirm dates, pay and eligibility on the official page before you apply.</p>
    </main>
    <footer class="site-footer">
      <span>${SITE}</span>
      <a href="/summer-internships">Internships</a><a href="/reu-programs">REU programs</a><a href="/guides">Guides</a><a href="/pricing">Pricing</a><a href="/schools">For schools</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="mailto:support@internium.app">Contact</a>
    </footer>
  </body>
</html>
`;
}

const STATIC_PAGES = ['/', '/about', '/pricing', '/schools', '/terms', '/privacy', '/subscriptions'];

export function createSeo({ catalog, research, clock = () => Date.now(), curatedFile = new URL('../data/programs.json', import.meta.url) } = {}) {
  let curated = null;
  let cache = { key: '', pages: null, updated: '' };

  async function build() {
    curated ||= await readFile(curatedFile, 'utf8').then(JSON.parse).catch(() => ({ checked: '', reu: [], highSchool: [] }));
    const [c, r] = await Promise.all([catalog?.all?.(), research?.all?.()].map((p) => Promise.resolve(p).catch(() => null)));
    const now = clock();
    const key = `${c?.generatedAt}|${r?.generatedAt}|${isoDay(now)}`;
    if (cache.key === key) return cache;
    const year = targetSummer(now);
    const jobs = openInternships(c, now);
    const reu = reuPrograms(r, year);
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
      fieldCounts: Object.fromEntries(Object.entries({ ...INTERNSHIP_FIELDS, ...SPECIALTIES }).map(([s, f]) => [s, jobs.filter((j) => f.test(j.title)).length])),
      reuCounts: Object.fromEntries(Object.entries(REU_FIELDS).map(([s, f]) => [s, reu.filter((x) => inField(x, f.re)).length])),
    };
    const pages = { ...internshipPages(d), ...researchPages(d), ...highSchoolPage(d), ...guidePages(), ...hubPage(d) };
    const stamp = (path) => (path.startsWith('/reu') || path.startsWith('/summer-research') ? r?.generatedAt : c?.generatedAt) || '';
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
