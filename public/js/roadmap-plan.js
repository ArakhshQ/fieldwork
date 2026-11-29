// The experience roadmap: a 12-month plan built from a student's year, field,
// place and goal. No AI and no cost: it follows the real recruiting calendar
// (summer research programs mostly close in February; many internships open in
// the fall and winter) and links every step to the tool that does it.

export const YEARS = ['First-year', 'Sophomore', 'Junior', 'Senior', 'Master’s', 'PhD', 'Recent graduate'];
export const GOALS = { research: 'Research', internship: 'Internships', both: 'Research and internships' };

/** Which group a profile's study level falls in. */
export function yearGroup(level = '') {
  const l = String(level).toLowerCase();
  if (/first|fresh/.test(l)) return 'first';
  if (/soph/.test(l)) return 'soph';
  if (/junior/.test(l)) return 'junior';
  if (/senior/.test(l)) return 'senior';
  if (/master|phd|doctor|grad student/.test(l)) return 'grad';
  if (/recent/.test(l)) return 'recent';
  return 'soph'; // "Undergraduate" without a year: a sensible middle
}

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

// The year, as students live it: each phase has the months it covers.
const PHASES = [
  { key: 'fall', label: 'Fall', months: [8, 9, 10] },
  { key: 'winter', label: 'Winter: summer applications', months: [11, 0, 1] },
  { key: 'spring', label: 'Spring', months: [2, 3, 4] },
  { key: 'summer', label: 'Summer', months: [5, 6, 7] },
];
const phaseOf = (m) => PHASES.findIndex((p) => p.months.includes(m));

/** The next four phases from `today` (the current one first), with their real dates. */
export function upcomingPhases(today) {
  const d = new Date(`${today}T12:00:00Z`);
  let cy = d.getUTCFullYear();
  let cm = d.getUTCMonth();
  const first = phaseOf(cm);
  const out = [];
  for (let k = 0; k < 4; k++) {
    const p = PHASES[(first + k) % 4];
    const endMonth = p.months[p.months.length - 1];
    const endYear = endMonth >= cm ? cy : cy + 1;
    const startMonth = p.months[0];
    const startYear = startMonth > endMonth ? endYear - 1 : endYear;
    const label = p.key === 'winter' ? `${p.label} ${startYear}–${String(endYear).slice(2)}` : `${p.label} ${endYear}`;
    out.push({ key: p.key, label, start: iso(startYear, startMonth, 1), end: iso(endYear, endMonth, lastDay(endYear, endMonth)) });
    // Continue from the month after this phase ends.
    cm = (endMonth + 1) % 12;
    cy = endMonth === 11 ? endYear + 1 : endYear;
  }
  return out;
}

// How many of each thing, by year: [professors to email, applications, local searches]
const TARGETS = {
  first: { email: 3, apply: 3, scout: 1 },
  soph: { email: 5, apply: 6, scout: 2 },
  junior: { email: 6, apply: 10, scout: 2 },
  senior: { email: 4, apply: 12, scout: 2 },
  grad: { email: 5, apply: 8, scout: 2 },
  recent: { email: 4, apply: 15, scout: 3 },
};

/**
 * Build a roadmap.
 * @param {{ level: string, field: string, city?: string, state?: string, goal?: 'research'|'internship'|'both', today: string }} o
 */
export function buildRoadmap(o) {
  const group = yearGroup(o.level);
  const goal = GOALS[o.goal] ? o.goal : 'both';
  const field = String(o.field || '').trim().slice(0, 100) || 'your field';
  const place = [o.city, o.state].filter(Boolean).join(', ');
  const near = place ? `near ${place}` : 'near you';
  const t = TARGETS[group];
  const research = goal !== 'internship';
  const internship = goal !== 'research';
  const phases = upcomingPhases(o.today);
  // The current phase starts today and lasts at least four weeks, so nothing
  // is due tomorrow when a roadmap is made near the end of a season.
  const soon = new Date(`${o.today}T12:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 28);
  const minEnd = soon.toISOString().slice(0, 10);
  phases[0] = { ...phases[0], label: 'Right now', start: o.today, end: phases[0].end < minEnd ? minEnd : phases[0].end };
  const steps = [];
  const add = (phase, s) => steps.push({ phase: phase.key, due: s.due || phase.end, ...s });
  const isSenior = group === 'senior' || group === 'recent';

  phases.forEach((ph, idx) => {
    const first = idx === 0;
    if (first) {
      add(ph, { id: 'profile', title: 'Finish your profile', detail: 'Your field, year and city let every search and tool fit you.', metric: 'profile', target: 1, action: { type: 'hash', hash: '#profile', label: 'Open profile' } });
      add(ph, { id: 'resume', title: 'Get your résumé reviewed', detail: 'Upload it once; every application tool uses it.', metric: 'resume', target: 1, action: { type: 'tool', tool: 'resume', label: 'Review my résumé' } });
    }
    if (ph.key === 'fall') {
      if (research)
        add(ph, { id: `${ph.key}-email`, title: `Email ${t.email} professors whose work fits ${field}`, detail: group === 'first' ? 'Ask to join a lab for credit or as a volunteer this year. Short, specific emails get replies.' : 'Ask about joining their lab this spring or summer. Mention one paper or project of theirs.', metric: 'outreach', target: t.email, action: { type: 'research', q: field, label: 'Find labs' } });
      if (internship)
        add(ph, { id: `${ph.key}-scout`, title: `Search for internships ${near}`, detail: isSenior ? 'Many full-time and fall roles post now. Local employers often hire without big job boards.' : 'Big companies recruit for summer in the fall. Local hospitals, labs and companies post later, so check both.', metric: 'scout', target: t.scout, action: { type: 'scout', label: 'Run Local Scout' } });
      if (isSenior)
        add(ph, { id: `${ph.key}-apply`, title: `Apply to ${t.apply} full-time roles or programs`, detail: 'Fall is the main hiring season for new graduates.', metric: 'applied', target: t.apply, action: { type: 'hash', hash: '#applications', label: 'Track applications' } });
      if (group === 'junior' || group === 'soph')
        add(ph, { id: `${ph.key}-letters`, title: 'Ask 2 people for recommendation letters', detail: 'Summer programs ask for letters in January. Ask now so they have time.', metric: null, action: { type: 'tool', tool: 'letter', label: 'Write the request' } });
    }
    if (ph.key === 'winter') {
      if (research && !isSenior)
        add(ph, { id: `${ph.key}-programs`, title: 'Apply to summer research programs', detail: 'Most paid summer research programs close between late January and early March. Save the ones that fit and apply early.', due: iso(Number(ph.end.slice(0, 4)), 1, 15), metric: 'saved_research', target: group === 'first' ? 2 : 4, action: { type: 'research', q: `${field} summer research`, label: 'Find programs' } });
      if (internship)
        add(ph, { id: `${ph.key}-apply`, title: isSenior ? `Apply to ${t.apply} roles` : `Apply to ${t.apply} summer internships`, detail: isSenior ? 'Spring start dates and post-graduation roles open now.' : 'Apply to a mix: a few reaches, most good fits, some local places you can reach easily.', metric: 'applied', target: t.apply, action: { type: 'scout', label: 'Find internships' } });
      if (research && group !== 'first')
        add(ph, { id: `${ph.key}-follow`, title: 'Follow up with professors who haven’t replied', detail: 'A short, polite follow-up after 10 days often gets the reply.', metric: 'reply', target: 1, action: { type: 'hash', hash: '#applications', label: 'See who replied' } });
    }
    if (ph.key === 'spring') {
      add(ph, { id: `${ph.key}-interview`, title: 'Practice for interviews', detail: 'Do one full practice before your first real interview.', metric: null, action: { type: 'tool', tool: 'interview', label: 'Practice now' } });
      if (internship)
        add(ph, { id: `${ph.key}-local`, title: `Look again ${near}`, detail: 'Local employers and campus offices post summer roles late. Spring is when many open.', metric: 'scout', target: 1, action: { type: 'scout', label: 'Run Local Scout' } });
      if (research)
        add(ph, { id: `${ph.key}-email`, title: group === 'first' ? 'Ask a professor about summer or fall' : 'Lock in a summer or fall lab spot', detail: 'Professors plan their summer teams in April. A short email now is well timed.', metric: 'outreach', target: Math.max(2, Math.ceil(t.email / 2)), action: { type: 'research', q: field, label: 'Find labs' } });
      add(ph, { id: `${ph.key}-decide`, title: 'Decide and accept', detail: 'Compare offers, ask about pay and hours, and reply to every place, even the ones you turn down.', metric: 'offer', target: 1, action: { type: 'hash', hash: '#applications', label: 'Update my applications' } });
    }
    if (ph.key === 'summer') {
      add(ph, { id: `${ph.key}-log`, title: 'Keep a weekly log of what you did', detail: 'Two lines a week: what you built, learned or found. It becomes your résumé bullets and interview stories.', metric: null });
      add(ph, { id: `${ph.key}-resume`, title: 'Add this summer to your résumé', detail: 'Write it while it’s fresh, with numbers and results.', metric: null, action: { type: 'tool', tool: 'resume', label: 'Update my résumé' } });
      add(ph, { id: `${ph.key}-thanks`, title: 'Thank your supervisor and ask to stay in touch', detail: 'Ask if they’d write you a letter later, and whether you could continue in the fall.', metric: null, action: { type: 'tool', tool: 'letter', label: 'Draft a note' } });
    }
  });

  return {
    version: 1,
    created: o.today,
    level: o.level || '',
    field,
    city: o.city || '',
    state: o.state || '',
    goal,
    phases,
    steps,
    done: {},
  };
}

/**
 * How far a step has come, from what the student has actually done.
 * `activity` = counts by metric: { profile, resume, outreach, reply, applied, offer, saved_research, scout }.
 */
export function stepProgress(step, activity = {}, done = {}) {
  if (done[step.id]) return { count: step.target || 1, target: step.target || 1, complete: true, manual: true };
  if (!step.metric) return { count: 0, target: 1, complete: false, manual: true };
  const have = activity[step.metric] || 0;
  const target = step.target || 1;
  return { count: Math.min(have, target), target, complete: have >= target, manual: false };
}
