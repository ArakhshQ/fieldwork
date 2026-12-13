#!/usr/bin/env node
// Nightly collector: reads public job boards (Greenhouse, Lever, Ashby) for the
// employers in data/employers.json, keeps US internship postings, and writes
// data/internships.json plus a short report. Run by .github/workflows/collect-internships.yml.
//
//   node scripts/collect-internships.mjs [--out data/internships.json]
//
// The previous file is kept when too many boards fail, so one bad night never
// empties the catalog.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseLocation } from '../lib/locations.mjs';

const root = new URL('..', import.meta.url);
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? process.argv[outArg + 1] : fileURLToPath(new URL('data/internships.json', root));
const REPORT = OUT.replace(/\.json$/, '-report.json');
const CONCURRENCY = 6;
const TIMEOUT_MS = 20000;
const MAX_BYTES = 25 * 1024 * 1024;
const MIN_SUCCESS_RATE = 0.6;
// The scheduled job is stopped after 20 minutes. Workday sites are slow, so after this long no new one
// is started; the ones not reached keep their postings from the last run.
const WORKDAY_BUDGET_MS = 14 * 60 * 1000;

const INTERN = /\b(intern|interns|internship|internships|co-?op)\b/i;
// Word boundaries keep "Internal Audit" and "International Sales" out.
// Staff jobs that run internships ("Internship Coordinator", "Manager of Intern Programs") are not internships.
const RUNS_INTERNS = /\b(internships?|interns?|co-?op)\s+(programs?\s+)?(coordinator|manager|director|supervisor|recruiter|instructor|advisor|specialist)\b|\b(coordinator|manager|director|supervisor)\s+of\s+(the\s+)?(internships?|interns?|co-?op)\b/i;
export function isInternship(title, extra = '') {
  if (RUNS_INTERNS.test(title)) return false;
  return INTERN.test(title) || /^(intern|internship)$/i.test(String(extra || '').trim());
}

export function seasonOf(title) {
  const m = String(title).match(/\b(summer|fall|autumn|spring|winter)\b[\s,'’-]*(?:20)?(\d{2})\b/i);
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase().replace('autumn', 'fall')} 20${m[2]}`;
  const y = String(title).match(/\b(20\d{2})\b/);
  const s = String(title).match(/\b(summer|fall|spring|winter)\b/i);
  return s ? `${s[1][0].toUpperCase()}${s[1].slice(1).toLowerCase()}${y ? ' ' + y[1] : ''}` : '';
}

const clean = (v, max = 300) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isHttps = (u) => typeof u === 'string' && /^https:\/\//.test(u);

/** Shape one posting; returns null when it isn't a US internship. */
export function normalize({ ats, token, company, id, title, url, locations, remote, team, postedAt, extra }) {
  title = clean(title, 200);
  if (!title || !isHttps(url) || !isInternship(title, extra || '')) return null;
  const places = [];
  let isRemote = !!remote;
  let nonUs = false;
  for (const raw of locations.filter(Boolean)) {
    const p = parseLocation(raw);
    places.push(...p.places);
    isRemote ||= p.remote;
    nonUs ||= p.nonUs;
  }
  const unique = places.filter(
    (p, i) => places.findIndex((q) => q.city.toLowerCase() === p.city.toLowerCase() && q.state === p.state) === i,
  );
  // Keep it if it names a US place, or is remote without naming another country.
  if (!unique.length && !(isRemote && !nonUs)) return null;
  return {
    id: `${ats}:${token}:${id}`,
    title,
    company,
    url,
    places: unique.slice(0, 12),
    remote: isRemote,
    team: clean(team, 100),
    season: seasonOf(title),
    postedAt: postedAt && !Number.isNaN(new Date(postedAt).valueOf()) ? new Date(postedAt).toISOString() : '',
    source: ats,
  };
}

// ---- Board adapters ----------------------------------------------------------
export const ADAPTERS = {
  greenhouse: {
    url: (t) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t)}/jobs`,
    parse: (data, e) =>
      (data.jobs || []).map((j) =>
        normalize({
          ats: 'greenhouse',
          token: e.token,
          company: e.name,
          id: j.id,
          title: j.title,
          url: j.absolute_url,
          locations: [j.location?.name, ...(j.offices || []).map((o) => o.location || o.name)],
          team: (j.departments || [])[0]?.name,
          postedAt: j.first_published || j.updated_at,
        }),
      ),
  },
  lever: {
    url: (t) => `https://api.lever.co/v0/postings/${encodeURIComponent(t)}?mode=json`,
    parse: (data, e) =>
      (Array.isArray(data) ? data : []).map((j) =>
        normalize({
          ats: 'lever',
          token: e.token,
          company: e.name,
          id: j.id,
          title: j.text,
          url: j.hostedUrl,
          locations: [j.categories?.location, ...(j.categories?.allLocations || [])],
          remote: j.workplaceType === 'remote',
          team: j.categories?.team || j.categories?.department,
          postedAt: j.createdAt,
          extra: j.categories?.commitment,
        }),
      ),
  },
  ashby: {
    url: (t) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(t)}`,
    parse: (data, e) =>
      (data.jobs || [])
        .filter((j) => j.isListed !== false)
        .map((j) => {
          const addr = j.address?.postalAddress;
          const fromAddress =
            addr && /^(us|usa|united states)/i.test(addr.addressCountry || 'United States') && addr.addressLocality
              ? `${addr.addressLocality}, ${addr.addressRegion || ''}`
              : '';
          return normalize({
            ats: 'ashby',
            token: e.token,
            company: e.name,
            id: j.id,
            title: j.title,
            url: j.jobUrl,
            locations: [fromAddress, j.location, ...(j.secondaryLocations || []).map((s) => s.location)],
            remote: j.isRemote === true || j.workplaceType === 'Remote',
            team: j.department || j.team,
            postedAt: j.publishedAt,
            extra: j.employmentType,
          });
        }),
  },
};

async function fetchJson(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'InterniumInternshipCollector/1.0 (+https://github.com/ArakhshQ/fieldwork)' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('Response too large');
    return JSON.parse(text);
  }
}

// ---- Workday -------------------------------------------------------------------
// Hospitals, universities, car makers and most large employers post on Workday. Each careers site
// answers the same JSON search its own page uses. It has no "all jobs" feed, so we search it for
// "intern" and "co-op" and keep the titles that say so. Workday refuses Node's fetch (HTTP 429) but
// answers curl, so these calls go through curl. token: "tenant.wd5/SiteName".
const run = promisify(execFile);
async function curlJson(url, body) {
  const args = ['-sS', '--max-time', '25', '--compressed', '-H', 'Accept: application/json', '-A', 'Mozilla/5.0 (compatible; InterniumInternshipCollector/1.0; +https://internium.app)'];
  if (body) args.push('-X', 'POST', '-H', 'Content-Type: application/json', '-d', JSON.stringify(body));
  for (let attempt = 0; attempt < 2; attempt++) {
    const { stdout } = await run('curl', [...args, '-w', '\n%{http_code}', url], { maxBuffer: MAX_BYTES });
    const cut = stdout.lastIndexOf('\n');
    const status = Number(stdout.slice(cut + 1));
    if ((status === 429 || status >= 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 4000));
      continue;
    }
    if (status !== 200) throw new Error(`HTTP ${status}`);
    return JSON.parse(stdout.slice(0, cut));
  }
}

const US_STATE_NAMES = 'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|District of Columbia';
/** Workday writes places many ways: "US, CA, Santa Clara", "USA - MI - Detroit", "Detroit, Michigan, United States of America", "Boise, ID - Main Site". */
export function workdayPlace(raw) {
  let s = clean(raw, 200);
  if (!s) return '';
  const titled = (t) => (t === t.toUpperCase() ? t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : t).trim();
  // "US-IA-CEDAR RAPIDS-143 ~ 855 35Th St NE ~ BLDG 143"
  s = s.replace(/\s*~.*$/, '');
  let m = s.match(/^(?:US|USA)-([A-Z]{2})-([A-Za-z .']+?)(?:-\d.*)?$/);
  if (m) return `${titled(m[2])}, ${m[1]}`;
  // "United States-Oklahoma-Oklahoma City"
  m = s.match(new RegExp(`^United States(?: of America)?\\s*-\\s*(${US_STATE_NAMES})\\s*-\\s*(.+)$`, 'i'));
  if (m) return `${m[2].trim()}, ${m[1]}`;
  // "USA - Seal Beach, CA"
  m = s.match(/^(?:US|USA)\s*-\s*([A-Za-z .']+),\s*([A-Z]{2})$/);
  if (m) return `${m[1].trim()}, ${m[2]}`;
  m = s.match(/^(?:US|USA|United States)\s*[,-]\s*([A-Z]{2})\s*[,-]\s*([^,-][^,]*?)(?:\s*[,-]\s*.*)?$/);
  if (m) return `${m[2].trim()}, ${m[1]}`;
  m = s.match(/^([A-Z]{2})\s*-\s*([A-Za-z .'-]+)$/);
  if (m) return `${m[2].trim()}, ${m[1]}`;
  s = s.replace(/,?\s*(United States of America|United States|USA|US)\s*$/i, '');
  m = s.match(new RegExp(`^(.+?),\\s*(${US_STATE_NAMES})$`, 'i'));
  if (m) return `${m[1].trim()}, ${m[2]}`;
  // "Boise, ID - Main Site", "Austin, TX (Hybrid)"
  m = s.match(/^([A-Za-z .'-]+),\s*([A-Z]{2})\b/);
  if (m) return `${m[1].trim()}, ${m[2]}`;
  return s;
}

/** "Posted 19 Days Ago" → a date. "30+ Days Ago" has no date, so it stays empty until the posting itself is read. */
export function workdayPosted(text, now = Date.now()) {
  const s = String(text || '');
  if (/today/i.test(s)) return new Date(now).toISOString();
  if (/yesterday/i.test(s)) return new Date(now - 86400000).toISOString();
  const m = s.match(/(\d+)(\+)?\s+days?\s+ago/i);
  return m && !m[2] ? new Date(now - Number(m[1]) * 86400000).toISOString() : '';
}

async function collectWorkday(e) {
  const m = String(e.token).match(/^([a-z0-9-]+)\.(wd\d+)\/([A-Za-z0-9_-]+)$/);
  if (!m) throw new Error('Bad Workday token');
  const [, tenant, wd, site] = m;
  const base = `https://${tenant}.${wd}.myworkdayjobs.com`;
  const api = `${base}/wday/cxs/${tenant}/${site}`;
  const seen = new Map(); // path -> posting; `byType` marks ones the employer itself filed as internships
  let total = 0;
  // 1. The employer's own job-type filter, when it has an internship or co-op type: exact, whatever the title says.
  const first = await curlJson(`${api}/jobs`, { appliedFacets: {}, limit: 20, offset: 0, searchText: '' });
  const types = [];
  for (const f of Array.isArray(first?.facets) ? first.facets : [])
    if (['workerSubType', 'jobFamilyGroup', 'jobFamily'].includes(f?.facetParameter))
      for (const v of f.values || []) if (v?.id && /\b(interns?|internships?|co-?ops?)\b/i.test(v.descriptor || '') && !/non-?us/i.test(v.descriptor)) types.push([f.facetParameter, v.id]);
  for (const [param, id] of types.slice(0, 3)) {
    for (let offset = 0; offset < 200; offset += 20) {
      const data = await curlJson(`${api}/jobs`, { appliedFacets: { [param]: [id] }, limit: 20, offset, searchText: '' });
      const page = Array.isArray(data?.jobPostings) ? data.jobPostings : [];
      total += page.length;
      for (const p of page) if (p?.externalPath) seen.set(p.externalPath, { ...p, byType: true });
      if (page.length < 20) break;
    }
  }
  // 2. A word search, for employers with no such type. Workday's search is loose, so only titles that say so count.
  for (const [searchText, pages] of [['intern', types.length ? 1 : 3], ['co-op', 1]]) {
    for (let offset = 0; offset < pages * 20; offset += 20) {
      const data = await curlJson(`${api}/jobs`, { appliedFacets: {}, limit: 20, offset, searchText });
      const page = Array.isArray(data?.jobPostings) ? data.jobPostings : [];
      total += page.length;
      for (const p of page) if (p?.externalPath && isInternship(p.title || '') && !seen.has(p.externalPath)) seen.set(p.externalPath, p);
      if (page.length < 20) break;
    }
  }
  const jobs = [];
  let details = 0;
  for (const p of seen.values()) {
    let locations = [workdayPlace(p.locationsText)];
    let postedAt = workdayPosted(p.postedOn);
    // Several places: the posting itself lists them, with its exact date. Capped per employer, to stay quick.
    if (/^\d+ Locations$/i.test(p.locationsText || '') && details < 15) {
      details++;
      try {
        const info = (await curlJson(`${api}${p.externalPath}`))?.jobPostingInfo || {};
        if (/^\d+ Locations$/i.test(p.locationsText || '')) locations = [info.location, ...(info.additionalLocations || [])].map(workdayPlace);
        if (info.startDate) postedAt = info.startDate;
      } catch {
        /* keep what the list gave */
      }
    }
    jobs.push(
      normalize({
        ats: 'workday',
        // One employer can have several career sites showing the same posting, so the id is per employer.
        token: tenant,
        company: e.name,
        id: p.externalPath.split('/').pop(),
        title: p.title,
        url: `${base}/${site}${p.externalPath}`,
        locations,
        remote: /remote/i.test(p.locationsText || '') || /remote/i.test(p.remoteType || ''),
        postedAt,
        extra: p.byType ? 'Intern' : '',
      }),
    );
  }
  return { jobs: jobs.filter(Boolean), total };
}

async function collectOne(e) {
  if (e.ats === 'workday') return collectWorkday(e);
  const adapter = ADAPTERS[e.ats];
  if (!adapter) throw new Error(`Unknown board type ${e.ats}`);
  const data = await fetchJson(adapter.url(e.token));
  const all = adapter.parse(data, e);
  return { jobs: all.filter(Boolean), total: all.length };
}

async function main() {
  let { employers } = JSON.parse(await readFile(new URL('data/employers.json', root), 'utf8'));
  // For trying one kind of board by hand: COLLECT_ONLY=workday COLLECT_LIMIT=50 node scripts/collect-internships.mjs --out x.json
  if (process.env.COLLECT_ONLY) employers = employers.filter((e) => e.ats === process.env.COLLECT_ONLY);
  if (Number(process.env.COLLECT_LIMIT) > 0) employers = employers.slice(0, Number(process.env.COLLECT_LIMIT));
  // The catalog from the last run: a Workday site that doesn't answer this time keeps its postings
  // for up to two days, so one refused request never removes real internships.
  let previous = { generatedAt: '', jobs: [] };
  try {
    previous = JSON.parse(await readFile(OUT, 'utf8'));
  } catch {
    /* first run */
  }
  const previousFresh = Date.now() - new Date(previous.generatedAt || 0).valueOf() < 2 * 86400000;
  const report = { ok: [], failed: [] };
  const started = Date.now();
  const jobs = [];
  let next = 0;
  async function worker() {
    while (next < employers.length) {
      const e = employers[next++];
      try {
        if (e.ats === "workday" && Date.now() - started > WORKDAY_BUDGET_MS) throw new Error("Not reached this run");
        const { jobs: found, total } = await collectOne(e);
        jobs.push(...found);
        report.ok.push({ name: e.name, ats: e.ats, token: e.token, postings: total, internships: found.length });
      } catch (err) {
        const kept = e.ats === 'workday' && previousFresh ? (previous.jobs || []).filter((j) => typeof j?.id === 'string' && j.id.startsWith(`workday:${String(e.token).split(".")[0]}:`)) : [];
        jobs.push(...kept);
        report.failed.push({ name: e.name, ats: e.ats, token: e.token, error: String(err.message || err).slice(0, 120), ...(kept.length ? { keptFromLastRun: kept.length } : {}) });
      }
    }
  }
  // Every Workday employer is its own server, so more of them can be read at once.
  await Promise.all(Array.from({ length: employers.some((e) => e.ats === "workday") ? 16 : CONCURRENCY }, worker));

  const unique = [...new Map(jobs.map((j) => [j.id, j])).values()].sort(
    (a, b) => (b.postedAt || '').localeCompare(a.postedAt || '') || a.title.localeCompare(b.title),
  );
  // Workday sites refuse requests more often than the open feeds do, so the "did most boards answer?"
  // safety check counts only the open feeds.
  const feeds = employers.filter((e) => e.ats !== 'workday').length;
  const rate = feeds ? report.ok.filter((x) => x.ats !== 'workday').length / feeds : 1;
  const summary = {
    generatedAt: new Date().toISOString(),
    boardsChecked: employers.length,
    boardsOk: report.ok.length,
    internships: unique.length,
  };
  await writeFile(REPORT, JSON.stringify({ ...summary, ...report }, null, 1) + '\n');
  console.log(`Boards ok ${report.ok.length}/${employers.length}; internships ${unique.length}`);
  for (const f of report.failed) console.log(`  failed: ${f.name} (${f.ats}:${f.token}) ${f.error}`);
  if (rate < MIN_SUCCESS_RATE) {
    console.error(`Only ${Math.round(rate * 100)}% of boards answered; keeping the previous catalog.`);
    process.exit(1);
  }
  await writeFile(OUT, JSON.stringify({ ...summary, jobs: unique }) + '\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
