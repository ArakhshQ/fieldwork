import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoadmap, upcomingPhases, stepProgress, yearGroup } from '../public/js/roadmap-plan.js';

test('the year runs in four phases from today, across the new year', () => {
  assert.deepEqual(
    upcomingPhases('2026-11-29').map((p) => [p.key, p.start, p.end]),
    [
      ['fall', '2026-09-01', '2026-11-30'],
      ['winter', '2026-12-01', '2027-02-28'],
      ['spring', '2027-03-01', '2027-05-31'],
      ['summer', '2027-06-01', '2027-08-31'],
    ],
  );
  assert.equal(upcomingPhases('2027-12-10')[0].end, '2028-02-29', 'leap years included');
  assert.equal(upcomingPhases('2027-07-01')[3].key, 'spring');
});

test('a roadmap never starts with something due tomorrow', () => {
  const r = buildRoadmap({ level: 'Junior', field: 'biomedical engineering', city: 'Hanover', state: 'NH', goal: 'both', today: '2026-11-29' });
  assert.equal(r.phases[0].label, 'Right now');
  assert.equal(r.phases[0].start, '2026-11-29');
  assert.equal(r.phases[0].end, '2026-12-27');
  for (const s of r.steps) assert(s.due >= '2026-11-29', `${s.title} is due in the future`);
  assert(r.steps.every((s, i, all) => all.findIndex((x) => x.id === s.id) === i), 'step ids are unique');
});

test('steps fit the year and the goal', () => {
  const junior = buildRoadmap({ level: 'Junior', field: 'neuroscience', city: 'Boston', state: 'MA', goal: 'both', today: '2026-10-01' });
  const titles = junior.steps.map((s) => s.title);
  assert(titles.includes('Email 6 professors whose work fits neuroscience'));
  assert(titles.includes('Search for internships near Boston, MA'));
  assert(titles.includes('Ask 2 people for recommendation letters'));
  const programs = junior.steps.find((s) => s.id === 'winter-programs');
  assert.equal(programs.due, '2027-02-15', 'summer research programs mostly close in February');

  const research = buildRoadmap({ level: 'Sophomore', field: 'chemistry', goal: 'research', today: '2026-10-01' });
  assert(!research.steps.some((s) => s.action?.type === 'scout'), 'research only: no internship searches');
  const internships = buildRoadmap({ level: 'Sophomore', field: 'marketing', goal: 'internship', today: '2026-10-01' });
  assert(!internships.steps.some((s) => s.action?.type === 'research'), 'internships only: no lab searches');

  const senior = buildRoadmap({ level: 'Senior', field: 'economics', goal: 'both', today: '2026-10-01' });
  assert(senior.steps.some((s) => /full-time/.test(s.title)), 'seniors get full-time recruiting');
  assert(!senior.steps.some((s) => s.id === 'winter-programs'), 'and no summer programs for students about to graduate');

  const first = buildRoadmap({ level: 'First-year', field: 'biology', goal: 'research', today: '2026-10-01' });
  assert(first.steps.some((s) => s.title === 'Email 3 professors whose work fits biology'), 'smaller targets for first-years');
});

test('progress counts real activity, and a tick by hand always counts', () => {
  const r = buildRoadmap({ level: 'Junior', field: 'physics', goal: 'both', today: '2026-10-01' });
  const email = r.steps.find((s) => s.metric === 'outreach');
  assert.deepEqual(stepProgress(email, { outreach: 2 }), { count: 2, target: 6, complete: false, manual: false });
  assert.equal(stepProgress(email, { outreach: 9 }).complete, true);
  assert.equal(stepProgress(email, {}, { [email.id]: '2026-10-05' }).complete, true);
  const log = r.steps.find((s) => s.id === 'summer-log');
  assert.equal(stepProgress(log, { outreach: 50 }).complete, false, 'steps without a count only finish by hand');
});

test('study levels map to the right part of the plan', () => {
  assert.equal(yearGroup('First-year'), 'first');
  assert.equal(yearGroup('Sophomore'), 'soph');
  assert.equal(yearGroup('Master’s'), 'grad');
  assert.equal(yearGroup('Recent graduate'), 'recent');
  assert.equal(yearGroup('Undergraduate'), 'soph');
});
