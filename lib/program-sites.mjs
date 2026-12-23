// The official page, deadline and pay of NSF REU sites. Grant records have none of these, and they are
// what a student looks for first. data/program-sites.json holds what we read on each program's own
// page, by award number; hand-checked rows in data/programs.json win over it.
// Used by the search (lib/research.mjs) and the pages (lib/seo.mjs), so both say the same thing.
import { readFile } from 'node:fs/promises';

const file = (name) => new URL(`../data/${name}`, import.meta.url);
const read = (url) => readFile(url, 'utf8').then(JSON.parse).catch(() => null);
const web = (v) => (/^https?:\/\/[^\s"<>]+$/i.test(String(v || '')) ? String(v) : '');
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');

/** "February 1, 2027" */
export const longDate = (iso) =>
  isoDate(iso) ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';

export const awardOf = (id) => String(id || '').split(':').pop();

/**
 * One program's facts for today. A date that has passed is never shown as a deadline: it becomes
 * "Applications for summer 2027 closed on …".
 */
export function siteFacts(x, { today, checked = '', summer = '' }) {
  const site = web(x?.url);
  if (!site) return null;
  const deadline = isoDate(x.deadline);
  const past = !!deadline && deadline < today;
  return {
    site,
    siteChecked: isoDate(x.checked) || isoDate(checked),
    deadline: past ? '' : deadline,
    review: !deadline && isoDate(x.review) ? x.review : '',
    lastDeadline: isoDate(x.last),
    closed: past ? `Applications${summer ? ` for summer ${summer}` : ''} closed on ${longDate(deadline)}.` : String(x.closed || ''),
    siteNote: String(x.note || ''),
    stipend: String(x.stipend || ''),
  };
}

/** Award number -> facts, from both files. */
export function siteMap(sites, curated, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  const map = new Map();
  for (const [award, x] of Object.entries(sites?.programs || {})) {
    const f = siteFacts(x, { today, checked: sites.checked, summer: sites.summer });
    if (f) map.set(award, f);
  }
  for (const x of curated?.reu || []) {
    if (!x.award || (isoDate(x.deadline) && x.deadline < today)) continue;
    const f = siteFacts(x, { today, checked: curated.checked });
    if (f) map.set(String(x.award), { ...map.get(String(x.award)), ...f });
  }
  return map;
}

/** Some records give a lead's name in small letters: "ilaria berteletti" -> "Ilaria Berteletti". */
export const tidyName = (name) => {
  const v = String(name || '');
  return v && v === v.toLowerCase() ? v.replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : v;
};

/** Adds those facts to a research catalog's NSF programs. The files are read once; dates are worked out daily. */
export function createProgramSites({ sitesFile = file('program-sites.json'), curatedFile = file('programs.json'), clock = () => Date.now() } = {}) {
  let files = null;
  let made = { key: '', from: null, catalog: null };
  return async function withSites(catalog) {
    if (!Array.isArray(catalog?.programs)) return catalog;
    files ||= Promise.all([read(sitesFile), read(curatedFile)]);
    const [sites, curated] = await files;
    const now = clock();
    const key = new Date(now).toISOString().slice(0, 10);
    if (made.from === catalog && made.key === key) return made.catalog;
    const map = siteMap(sites, curated, now);
    const programs = catalog.programs.map((p) => ({ ...p, ...(p.pi ? { pi: tidyName(p.pi) } : {}), ...(p.source === 'nsf-reu' ? map.get(awardOf(p.id)) : null) }));
    made = { key, from: catalog, catalog: { ...catalog, programs } };
    return made.catalog;
  };
}
