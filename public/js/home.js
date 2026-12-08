// Home: greeting, profile readiness, upcoming dates, next steps and progress.
import { $, el, daysUntil, shortDate, downloadCalendar, applicationEvent, toast, fillStateSelect } from './ui.js';
import { getState, getResume, allOutreach, getOutreach } from './store.js';
import { icon } from './icons.js';
import { isPro } from './pro.js';
import { openScoutFor } from './studio.js';
import { connectionSummary, openConnectFor } from './connect.js';
import { paintCampusStrip, paintSchoolInvite, paintNudges } from './campus.js';
import { renderHomeRoadmap } from './roadmap.js';
import { mountScanner } from './scan.js';
import { countTo } from './motion.js';
import { voiceButton } from './voice.js';
import { signInDialog } from './profile.js';

const PROFILE_CHECKS = [
  ['name', 'Add your name'],
  ['school', 'Add your school'],
  ['major', 'Add your field'],
  ['level', 'Pick your study level'],
  ['interests', 'List your interests and skills'],
  ['state', 'Add where you are'],
];

function readiness() {
  const { profile } = getState();
  const done = PROFILE_CHECKS.filter(([k]) => profile[k]).length + (getResume() ? 2 : 0);
  return Math.round((done / (PROFILE_CHECKS.length + 2)) * 100);
}

function greeting(name) {
  const h = new Date().getHours();
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return name ? `${part}, ${name.split(' ')[0]}` : `${part}!`;
}

function nextSteps() {
  const { profile, saved, applications } = getState();
  const steps = [];
  const due = applications
    .filter((a) => a.status === 'Applied' && daysUntil(a.deadline) !== null && daysUntil(a.deadline) <= 0)
    .slice(0, 2);
  for (const a of due) steps.push({ text: `Follow up: ${a.title}`, href: '#applications', tone: 'coral', icon: 'mail' });
  for (const c of connectionSummary().due.slice(0, 2)) steps.push({ text: `Follow up with ${c.name}`, href: '#ai/connect', tone: 'coral', icon: 'people' });
  if (!profile.major || !profile.school) steps.push({ text: 'Finish your profile so results and drafts fit you', href: '#profile', tone: 'violet', icon: 'user' });
  if (!getResume()) steps.push({ text: 'Add your résumé (paste or upload)', href: '#ai/resume', tone: 'sun', icon: 'file' });
  if (saved.length < 3) steps.push({ text: 'Save at least three opportunities you like', href: '#discover', tone: 'sky', icon: 'bookmark' });
  if (!applications.some((a) => /^(nih|nsf):/.test(a.id)))
    steps.push({ text: 'Email a professor whose lab just got funding', href: '#discover', go: 'research', tone: 'mint', icon: 'flask' });
  if (applications.some((a) => a.status === 'Interview'))
    steps.push({ text: 'Practice for your interview', href: '#ai/interview', tone: 'coral', icon: 'mic' });
  if (applications.length && steps.length < 4) steps.push({ text: 'Ask the coach what to do this week', href: '#ai/coach', tone: 'violet', icon: 'chat' });
  return steps.slice(0, 5);
}

/** Local Scout on Home: a short form that runs the search on Discover. */
function buildHomeScout() {
  const box = $('home-scout');
  if (!box || box.dataset.built) return;
  box.dataset.built = '1';
  const p = getState().profile;
  const head = el('div', null, 'home-scout-head');
  const title = el('p', null, 'home-scout-title');
  title.append(icon('target'), el('span', 'Local Scout'));
  const badge = el('em', 'One free search a day', 'free-badge');
  head.append(title, badge);
  const lead = el('p', 'Searches hospitals, labs, companies, nonprofits and city offices near you on their own websites, and keeps only postings that are still open.', 'home-scout-lead');
  const form = el('form', null, 'home-scout-form');
  const mk = (label, control) => {
    const l = el('label', null, 'field');
    l.append(el('span', label, 'field-label'), control);
    return l;
  };
  const what = Object.assign(document.createElement('input'), { placeholder: 'e.g. marketing, medical devices', maxLength: 200, value: [p.major, p.interests].filter(Boolean).join(', ').slice(0, 200) });
  const city = Object.assign(document.createElement('input'), { placeholder: 'City', maxLength: 80, value: p.city || '' });
  const state = document.createElement('select');
  fillStateSelect(state, 'State');
  state.value = p.state || '';
  const go = el('button', null, 'button gold');
  go.type = 'submit';
  go.append(icon('target'), el('span', 'Scout'));
  // The big one: say it. Internium asks where and what, then runs Local Scout.
  const voice = voiceButton({
    mode: 'scout',
    className: 'on-dark big',
    label: 'Speak your search',
    onResult: (w, { run }) => openScoutFor(w, { run }),
    onNeedSignIn: () =>
      signInDialog({ title: 'Sign in to search by voice', why: 'Try voice search free with an Internium account: say where and what, and Local Scout does the rest. Pro has unlimited voice search.' }),
  });
  voice.querySelector('.voice-button-text').textContent = 'Speak your search';
  const sayRow = el('div', null, 'home-scout-say');
  sayRow.append(voice, el('span', 'Say where and what. Internium listens and searches for you.', 'home-scout-say-text'));
  const syncSay = () => (sayRow.hidden = voice.hidden);
  window.addEventListener('fieldwork:voice-config', syncSay);
  syncSay();
  form.append(mk('What kind of internship?', what), mk('City', city), mk('State', state), go);
  // The scanner beside the form shows the city as you type it.
  const tellScan = () => window.dispatchEvent(new CustomEvent('fieldwork:scan-city', { detail: city.value }));
  city.addEventListener('input', tellScan);
  setTimeout(tellScan, 0);
  go.classList.remove('gold');
  go.classList.add('foil');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (what.value.trim().length < 2) return toast('Say what kind of internship you want.');
    if (!city.value.trim() || !state.value) return toast('Add your city and state.');
    openScoutFor({ field: what.value.trim(), city: city.value.trim(), state: state.value }, { run: true });
  });
  box.append(head, lead, sayRow, form);
  const paint = () => {
    badge.hidden = isPro();
    badge.textContent = getState().user ? 'One free search a day' : 'Free with an account';
  };
  window.addEventListener('fieldwork:plan', paint);
  window.addEventListener('fieldwork:account', paint);
  paint();
}

function buildHomeConnect() {
  const form = $('home-connect-form');
  if (!form || form.dataset.built) return;
  form.dataset.built = '1';
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('home-connect-ask').value.trim();
    if (text.length < 8) {
      $('home-connect-ask').focus();
      return toast('Say who you want to meet, like “a marine biologist in Boston”.');
    }
    openConnectFor(text);
  });
}

export function renderHome() {
  buildHomeScout();
  buildHomeConnect();
  mountScanner($('home-scan'));
  paintNudges($('home-nudges'));
  paintSchoolInvite($('school-invite'));
  renderHomeRoadmap();
  paintCampusStrip($('home-campus'));
  const { profile, saved, applications } = getState();
  $('home-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  // New visitors, search engines and Google's app review see the name and what it does; students who gave a name get a greeting.
  $('home-hello').textContent = profile.name || applications.length ? greeting(profile.name) : 'Internium: find internships and research near you';

  const upcoming = applications
    .map((a) => ({ a, d: daysUntil(a.deadline) }))
    .filter(({ a, d }) => d !== null && d >= 0 && !['Offer', 'Closed'].includes(a.status))
    .sort((x, y) => x.d - y.d);
  const week = upcoming.filter((u) => u.d <= 7).length;
  $('home-summary').textContent = applications.length
    ? `You’re tracking ${applications.length} application${applications.length === 1 ? '' : 's'}${week ? `, with ${week} date${week === 1 ? '' : 's'} this week` : ''}.`
    : profile.name
      ? 'Tell Local Scout what you want and where, then let Internium do the applying with you.'
      : 'Internium helps students find internships, research programs and people to learn from, then helps them apply. Free to search, no account needed.';

  // Profile readiness
  const pct = readiness();
  $('home-ring-value').textContent = `${pct}%`;
  $('home-ready').hidden = pct >= 100;

  // Coming up
  const list = $('home-deadlines');
  list.replaceChildren();
  if (!upcoming.length) {
    const li = el('li', null, 'empty-line');
    li.append(el('span', 'No dates yet. Add deadlines in Applications and they’ll show up here.'));
    list.append(li);
  }
  for (const { a, d } of upcoming.slice(0, 5)) {
    const li = el('li');
    const badge = el('span', d === 0 ? 'Today' : d === 1 ? '1 day' : `${d} days`, `day-badge ${d <= 3 ? 'hot' : d <= 7 ? 'warm' : ''}`);
    const text = el('div', null, 'deadline-text');
    text.append(el('strong', a.title), el('small', `${a.status} · ${shortDate(a.deadline + 'T12:00:00')}`));
    li.append(badge, text);
    list.append(li);
  }

  const cal = $('home-calendar');
  cal.hidden = !upcoming.length;
  cal.onclick = () => {
    downloadCalendar(upcoming.map(({ a }) => applicationEvent(a, a.status === 'Applied' && !!getOutreach(a.id))));
    toast('Calendar file downloaded. Open it to add the dates, with a reminder the day before each one.');
  };

  // Next steps
  const steps = $('home-steps');
  steps.replaceChildren();
  const todo = nextSteps();
  if (!todo.length) steps.append(el('li', 'You’re all caught up. Nice work.', 'empty-line'));
  for (const s of todo) {
    const li = el('li');
    const a = el('a', null, `step ${s.tone}`);
    a.href = s.href;
    if (s.go) a.dataset.go = s.go;
    a.append(icon(s.icon), el('span', s.text), icon('arrow', 'icon go-arrow'));
    li.append(a);
    steps.append(li);
  }

  // Progress
  const count = (st) => applications.filter((a) => a.status === st).length;
  const met = connectionSummary();
  const sent = allOutreach().length + met.sent;
  const replies = allOutreach().filter((o) => o.repliedAt).length + met.replied;
  const rate = sent ? Math.round((replies / sent) * 100) : null;
  const stats = [
    ['Saved', saved.length, 'bookmark'],
    ['Applying', count('Preparing') + count('Applied'), 'briefcase'],
    ['People contacted', sent, 'send'],
    [rate === null ? 'Replies' : `Replies (${rate}%)`, replies, 'mail'],
    ['Interviews', count('Interview'), 'mic'],
    ['Offers', count('Offer'), 'check'],
  ];
  const box = $('home-stats');
  if (box.childElementCount !== stats.length)
    box.replaceChildren(
      ...stats.map(([, , ic]) => {
        const s = el('div', null, 'stat spot');
        s.append(icon(ic), el('strong', '0'), el('span'));
        return s;
      }),
    );
  stats.forEach(([label, n], i) => {
    const s = box.children[i];
    s.querySelector('span:last-child').textContent = label;
    countTo(s.querySelector('strong'), n);
  });
}
