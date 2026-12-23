// Home: the landing (public/js/landing/), and for returning students their season: greeting, profile
// readiness, upcoming dates, next steps and progress. Local Scout's microphone and Connect's box live here too.
import { $, el, daysUntil, shortDate, downloadCalendar, applicationEvent, toast } from './ui.js';
import { getState, getResume, allOutreach, getOutreach, getRoadmap } from './store.js';
import { icon } from './icons.js';
import { isPro } from './pro.js';
import { inApp } from './platform.js';
import { openScoutFor, freeScoutBadge } from './studio.js';
import { connectionSummary, openConnectFor } from './connect.js';
import { paintCampusStrip, paintSchoolInvite, paintNudges } from './campus.js';
import { renderHomeRoadmap } from './roadmap.js';
import { mountScanner } from './scan.js';
import { countTo } from './motion.js';
import { openVoice, voiceAvailable, voiceFreeUsed } from './voice.js';
import { lookupPerson, personPhoto } from './person-photo.js';
import { buildHomeSearch, canDictate, dictate } from './home-search.js';
import { mountShowcase } from './showcase.js';
import { mountLanding } from './landing/index.js';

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

/** Things to say, shown one at a time under the microphone. The student's own field comes first. */
function examples(p) {
  const where = p.city ? `in ${p.city}` : 'near me';
  const own = p.major ? [`${p.major} internships ${where}`] : [];
  return [...own, `Paid marketing internships ${where} this summer`, 'Research in a biology lab near Boston', 'Hospital volunteering and internships within 25 miles', 'Engineering internships in Austin and Dallas'];
}

/** Local Scout on Home: one big microphone. Say what and where; Internium asks anything missing and runs the search. */
let homeMic = null;

// Two people Connect would find, from this week's newly funded labs (public grant records), so the
// plate shows what a result looks like before anyone searches.
let examplesDone = false;
/** Run fn once the node is on screen, so a visitor who never scrolls costs no lookup. */
function seen(node, fn) {
  if (!('IntersectionObserver' in window)) return void fn();
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    fn();
  });
  requestAnimationFrame(() => io.observe(node));
}
async function paintConnectExamples(box) {
  if (!box || examplesDone) return;
  examplesDone = true;
  try {
    const topic = (getState().profile.major || 'neuroscience').slice(0, 80);
    const res = await fetch(`/api/research?${new URLSearchParams({ q: topic })}`);
    if (!res.ok) return;
    const labs = (await res.json()).labs?.results || [];
    const seen = new Set();
    const two = labs.filter((l) => l.pi && l.institution && l.projectTitle && !seen.has(l.institution) && seen.add(l.institution)).slice(0, 2);
    if (two.length < 2) return;
    const row = (label, value) => {
      const d = el('div', null, 'example-fact');
      d.append(el('small', label), el('span', value));
      return d;
    };
    const cards = two.map((l) => {
      const card = el('article', null, 'example-person');
      const top = el('div', null, 'example-top');
      const who = el('div');
      who.append(el('strong', l.pi), el('span', l.institution));
      const initials = el('span', l.pi.split(' ').map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase(), 'example-avatar');
      // Their photo replaces the initials when their own page has one; the LinkedIn mark opens their
      // profile when we find it, and otherwise looks them up in Connect.
      const person = { name: l.pi, org: l.institution };
      const linked = el('button', 'in', 'example-in');
      linked.type = 'button';
      linked.title = 'LinkedIn';
      linked.setAttribute('aria-label', `Find ${l.pi} on LinkedIn`);
      linked.addEventListener('click', () => openConnectFor(`${l.pi} at ${l.institution}`));
      top.append(initials, who, linked);
      seen(card, async () => {
        const found = await lookupPerson(person, { deep: true });
        if (found?.linkedin && /^https:\/\/([a-z]+\.)?linkedin\.com\//.test(found.linkedin)) {
          const a = Object.assign(el('a', 'in', 'example-in'), { href: found.linkedin, target: '_blank', rel: 'noopener noreferrer', title: 'LinkedIn' });
          a.setAttribute('aria-label', `${l.pi} on LinkedIn`);
          linked.replaceWith(a);
        }
        const photo = personPhoto(person, { size: 'sm' });
        new MutationObserver(() => (initials.hidden = !photo.hidden)).observe(photo, { attributes: true, attributeFilter: ['hidden'] });
        initials.before(photo);
      });
      const go = el('button', 'Connect', 'button');
      go.type = 'button';
      go.addEventListener('click', () => openConnectFor(`${l.pi} at ${l.institution}, or people working on similar research`));
      card.append(top, row('Working on', l.projectTitle), row('New funding', `${l.host || 'Grant'}${l.awardDate ? `, ${new Date(`${l.awardDate}T12:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : ''}`), go);
      return card;
    });
    box.replaceChildren(el('p', `Two people you could meet in ${topic.toLowerCase()}`, 'example-head'), ...cards);
    box.hidden = false;
  } catch {
    /* examples are extra: the search box still works */
  }
}
function buildHomeScout() {
  const box = $('home-scout');
  if (!box || box.dataset.built) return;
  box.dataset.built = '1';
  const p = getState().profile;

  // The microphone is the radar's ivory core (renderHome puts it in the middle of #home-scan).
  // While it listens, a sound wave rings it.
  const wave = () => {
    const w = el('span', null, 'scout-wave');
    w.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 14; i++) {
      const bar = el('span');
      bar.style.setProperty('--i', String(i));
      w.append(bar);
    }
    return w;
  };
  const mic = el('button', null, 'scout-mic');
  mic.type = 'button';
  for (let i = 0; i < 2; i++) mic.append(el('span', null, 'scout-mic-ring'));
  const core = el('span', null, 'scout-mic-core');
  core.append(icon('mic'));
  mic.append(wave(), core);
  homeMic = mic;

  const cta = el('p', null, 'scout-voice-cta');
  const say = el('p', null, 'scout-voice-say');
  say.setAttribute('aria-live', 'off');

  // Typing Local Scout (the box at the top is the instant search): it opens Local Scout on Discover with the student's field and city filled in.
  const typeIt = () => openScoutFor({ field: [p.major, p.interests].filter(Boolean).join(', ').slice(0, 200), city: p.city || '', state: p.state || '' }, { run: false });

  let listening = false;
  const state = () => (!getState().user ? (canDictate() ? 'guest' : 'type') : !voiceAvailable() ? 'off' : !isPro() && voiceFreeUsed() ? 'used' : 'ready');
  mic.addEventListener('click', () => {
    const s = state();
    if (s === 'off') return typeIt();
    // No account: the words go into the search box and the free search runs. Nothing to sign in to first.
    if (s === 'type') return $('home-q').focus();
    if (s === 'guest')
      return dictate((on) => {
        listening = on;
        mic.classList.toggle('listening', on);
        paint();
      });
    if (s === 'used') {
      toast('You’ve used your free voice search. Type your search here, or go Pro for unlimited voice search.');
      return typeIt();
    }
    openVoice({ mode: 'scout', onResult: (w, { run }) => openScoutFor(w, { run }) });
  });

  const actions = el('div', null, 'lp-scout-actions');
  const go = el('button', 'Scout my city', 'button large');
  go.type = 'button';
  go.addEventListener('click', typeIt);
  const alt = el('button', 'Prefer to type?', 'link-button scout-voice-alt');
  alt.type = 'button';
  alt.addEventListener('click', typeIt);
  actions.append(go, alt);
  const fine = el('p', null, 'lp-aside scout-fine');
  const badge = el('em', freeScoutBadge(), 'free-badge');
  box.append(cta, say, actions, fine);

  let lines = examples(p);
  let n = 0;
  const showExample = () => {
    say.classList.remove('in');
    void say.offsetWidth; // restart the fade for each line
    say.textContent = `“${lines[n % lines.length]}”`;
    say.classList.add('in');
    n += 1;
  };
  const paint = () => {
    const s = state();
    box.dataset.voice = s;
    badge.textContent = freeScoutBadge();
    // Guests read the plain terms; signed-in free students see what they have left; Pro sees nothing.
    if (isPro()) fine.replaceChildren();
    else if (!getState().user) fine.replaceChildren('4 free searches a month with a free account.');
    else fine.replaceChildren(badge);
    cta.textContent = listening ? 'Listening…' : { ready: 'Tap the microphone and say what you want, and where', guest: 'Or tap the microphone and say it', type: 'Or type it in the search at the top', used: 'Tap for Local Scout, near you', off: 'Tap for Local Scout, near you' }[s];
    mic.setAttribute('aria-label', { ready: 'Search Local Scout by voice', guest: 'Say what you’re looking for', type: 'Go to the search box' }[s] || 'Open Local Scout to type your search');
    lines = examples(getState().profile);
  };
  for (const e of ['fieldwork:voice-config', 'fieldwork:plan', 'fieldwork:account']) window.addEventListener(e, paint);
  paint();
  showExample();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => !document.hidden && box.isConnected && showExample(), 4200);
  // The radar shows the student's city.
  setTimeout(() => window.dispatchEvent(new CustomEvent('fieldwork:scan-city', { detail: p.city || '' })), 0);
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

// Once per visit on a phone: tell the server log where the gold map and the words under it really are,
// so a layout that only goes wrong on someone's iPhone can be seen (numbers only).
let mapChecked = false;
function checkMapLayout() {
  if (mapChecked || innerWidth > 1024) return;
  mapChecked = true;
  setTimeout(() => {
    try {
      const r = (s) => {
        const e = document.querySelector(s);
        if (!e) return null;
        const b = e.getBoundingClientRect();
        return [b.left, b.top + scrollY, b.width, b.height];
      };
      const rects = { art: r('#home-scan'), scan: r('#home-scan .scan'), canvas: r('#home-scan .scan-canvas'), mic: r('#home-scan .scout-mic'), cta: r('.scout-voice-cta'), say: r('.scout-voice-say'), alt: r('.scout-voice-alt') };
      const c = rects.canvas;
      const overlap = !!c && ['cta', 'say', 'alt'].some((k) => rects[k] && rects[k][2] > 0 && rects[k][1] < c[1] + c[3] - 2 && rects[k][1] + rects[k][3] > c[1] + 2);
      const body = { vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio, zoom: window.visualViewport?.scale || 1, scrollY, overlap, rects };
      fetch('/api/layout/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
    } catch {
      /* a check only */
    }
  }, 3000);
}

export function renderHome() {
  buildHomeSearch();
  mountLanding();
  mountShowcase();
  buildHomeScout();
  buildHomeConnect();
  mountScanner($('home-scan'));
  const plate = $('home-scan')?.querySelector('.scan');
  if (plate && homeMic && homeMic.parentNode !== plate) plate.append(homeMic);
  checkMapLayout();
  paintNudges($('home-nudges'));
  paintSchoolInvite($('school-invite'));
  renderHomeRoadmap();
  paintCampusStrip($('home-campus'));
  const { profile, saved, applications, user } = getState();
  // The h1 never changes (new visitors, search engines and Google's app review read it). A returning
  // student gets their own season under the board, greeted by name.
  $('home-greet').textContent = profile.name ? greeting(profile.name) : user ? 'Welcome back' : 'Your list so far';
  $('home-season').hidden = !(user || saved.length || applications.length || getRoadmap());
  // The Pro section is for visitors who could buy it on the website: never in the phone app, never for Pro.
  $('home-pro').hidden = inApp() || isPro();
  // The phone app sells nothing: no prices anywhere on Home.
  if (inApp()) for (const n of document.querySelectorAll('#view-home [data-web-only]')) n.hidden = true;
  paintConnectExamples($('home-connect-examples'));
  // Dates, next steps and progress mean something once there is something to track.
  $('home-grid').hidden = !(applications.length || saved.length);

  const upcoming = applications
    .map((a) => ({ a, d: daysUntil(a.deadline) }))
    .filter(({ a, d }) => d !== null && d >= 0 && !['Offer', 'Closed'].includes(a.status))
    .sort((x, y) => x.d - y.d);

  // Profile readiness
  const pct = readiness();
  $('home-ring-value').textContent = `${pct}%`;
  $('home-ready').hidden = pct >= 100 || (!pct && !getState().user); // "0% ready" says nothing to a new visitor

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

// The plan arrives after the first paint: hide the Pro section as soon as we know the student has Pro.
if (typeof window !== 'undefined')
  window.addEventListener('fieldwork:plan', () => {
    const band = $('home-pro');
    if (band) band.hidden = inApp() || isPro();
  });
