// Campus: the school side of Internium, shown when a student's school has a plan.
// Students: the campus board. Faculty: the board and their own posts.
// Staff: an anonymous outcomes dashboard, the board, local employers and people.
import { $, el, toast, openDialog, closeDialog, shortDate, daysUntil, safeLink } from './ui.js';
import { getState, getDb, track, joinSchool, myNudges, markNudge } from './store.js';
import { icon } from './icons.js';

const KINDS = { research: 'Research', internship: 'Internship', program: 'Program' };
const TABS = {
  student: [['board', 'Campus board']],
  faculty: [['board', 'Campus board'], ['mine', 'Your posts']],
  staff: [['overview', 'Overview'], ['messages', 'Messages'], ['board', 'Campus board'], ['employers', 'Local employers'], ['people', 'Faculty and staff']],
};
const school = () => getState().school;
const role = () => school()?.role || null;
const num = (n) => (typeof n === 'number' ? n.toLocaleString() : '—');

// ---- Data ---------------------------------------------------------------------
let postsCache = { at: 0, schoolId: null, posts: [], counts: new Map() };
async function loadPosts(force = false) {
  const db = getDb();
  const s = school();
  if (!db || !s) return [];
  if (!force && postsCache.schoolId === s.id && Date.now() - postsCache.at < 60000) return postsCache.posts;
  const [posts, counts] = await Promise.all([
    db.from('school_posts').select('*').eq('school_id', s.id).order('created_at', { ascending: false }).limit(300),
    db.rpc('school_post_counts'),
  ]);
  if (posts.error) throw posts.error;
  postsCache = {
    at: Date.now(),
    schoolId: s.id,
    posts: posts.data || [],
    counts: new Map((counts.data || []).map((c) => [c.post_id, c])),
  };
  return postsCache.posts;
}
async function rpc(name, params) {
  const { data, error } = await getDb().rpc(name, params);
  if (error) throw new Error(error.message || 'Something went wrong. Try again.');
  return data;
}

/** Open campus posts that match a search, for Discover and Home. */
export async function campusMatches(query = '', limit = 3) {
  if (!school()?.active) return [];
  const posts = (await loadPosts().catch(() => [])).filter((p) => p.status === 'open' && !(p.deadline && daysUntil(p.deadline) < 0));
  const words = String(query).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const hits = words.length
    ? posts.filter((p) => {
        const text = `${p.title} ${p.org} ${p.description} ${p.kind}`.toLowerCase();
        return words.some((w) => text.includes(w));
      })
    : posts;
  return hits.slice(0, limit);
}

// ---- Navigation ------------------------------------------------------------------
let painted = '';
export function paintCampusNav() {
  const s = school();
  const nav = $('campus-nav');
  if (nav) {
    nav.hidden = !s;
    nav.lastChild.textContent = s ? (s.role === 'student' ? 'Campus' : 'Campus office') : 'Campus';
  }
  const tab = $('campus-tab');
  if (tab) tab.hidden = !s;
  const inv = getState().schoolInvite;
  const key = s ? `${s.id}:${s.role}` : inv ? `invite:${inv.id}:${!!inv.locked}` : '';
  if (key !== painted && location.hash.startsWith('#campus')) showCampus(location.hash.split('/')[1] || '');
}

export function showCampus(sub = '') {
  const s = school();
  const inv0 = getState().schoolInvite;
  painted = s ? `${s.id}:${s.role}` : inv0 ? `invite:${inv0.id}:${!!inv0.locked}` : '';
  const root = $('campus-root');
  if (!s && getState().schoolInvite) {
    const box = inviteBox();
    box.classList.add('card-surface');
    root.replaceChildren(box);
    return;
  }
  if (!s) {
    const box = el('div', null, 'campus-empty card-surface');
    box.append(
      el('h1', 'Campus'),
      el('p', getState().user ? 'Your school doesn’t have an Internium plan yet. When it does, students get Pro through the school and offices can post openings here.' : 'Sign in with your school email to see your campus board, if your school has an Internium plan.'),
    );
    const a = el('a', 'Internium for Schools', 'button ghost');
    a.href = '/schools';
    box.append(a);
    root.replaceChildren(box);
    return;
  }
  const tabs = TABS[s.role] || TABS.student;
  const current = tabs.some(([k]) => k === sub) ? sub : tabs[0][0];

  const head = el('header', null, 'campus-head');
  const title = el('div');
  title.append(el('h1', s.name));
  const line =
    s.role === 'student'
      ? s.active
        ? `Pro is included through ${shortDate(s.endsOn)}, from your school. Openings posted by your campus are below.`
        : 'Your school’s plan has ended. Your saved work stays with you.'
      : s.role === 'faculty'
        ? 'Post research spots and openings for your students, and see how many are interested.'
        : 'Your office’s view. Everything here is anonymous: totals only, with small groups folded together.';
  title.append(el('p', line, 'campus-lead'));
  head.append(title);
  if (s.role !== 'student') {
    const add = el('button', null, 'button gold');
    add.type = 'button';
    add.append(icon('plus'), el('span', 'Post an opening'));
    add.addEventListener('click', () => postDialog());
    head.append(add);
  }

  const nav = el('nav', null, 'campus-tabs');
  nav.setAttribute('aria-label', 'Campus');
  for (const [k, label] of tabs) {
    if (tabs.length === 1) break;
    const a = el('a', label);
    a.href = `#campus/${k}`;
    if (k === current) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  const body = el('div', null, 'campus-body');
  root.replaceChildren(head, ...(tabs.length > 1 ? [nav] : []), body);
  ({ overview: renderOverview, messages: renderMessages, board: renderBoard, mine: renderMine, employers: renderEmployers, people: renderPeople })[current](body);
}

const loading = (text) => {
  const p = el('p', text, 'campus-loading fine');
  p.setAttribute('role', 'status');
  return p;
};
const failed = (body, err) => body.replaceChildren(el('p', err?.message || 'Couldn’t load this. Check your connection and try again.', 'form-error'));

// ---- Board ---------------------------------------------------------------------------
async function renderBoard(body) {
  body.replaceChildren(loading('Loading the campus board…'));
  let posts;
  try {
    posts = await loadPosts(true);
  } catch (err) {
    return failed(body, err);
  }
  const visible = role() === 'staff' ? posts : posts.filter((p) => p.status === 'open');
  let kind = '';
  let query = '';
  const bar = el('div', null, 'campus-filter');
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Search the board';
  search.setAttribute('aria-label', 'Search the campus board');
  search.addEventListener('input', () => ((query = search.value.trim().toLowerCase()), paint()));
  const chips = el('div', null, 'chip-row');
  for (const [k, label] of [['', 'All'], ['research', 'Research'], ['internship', 'Internships'], ['program', 'Programs']]) {
    const c = el('button', label, 'chip');
    c.type = 'button';
    c.setAttribute('aria-pressed', String(k === kind));
    c.addEventListener('click', () => {
      kind = k;
      for (const b of chips.children) b.setAttribute('aria-pressed', String(b === c));
      paint();
    });
    chips.append(c);
  }
  bar.append(search, chips);
  const list = el('div', null, 'campus-posts');
  const paint = () => {
    const shown = visible.filter(
      (p) => (!kind || p.kind === kind) && (!query || `${p.title} ${p.org} ${p.description} ${p.location || ''}`.toLowerCase().includes(query)),
    );
    if (!shown.length) {
      const empty = el('div', null, 'empty-result');
      empty.append(icon('campus'), el('h3', visible.length ? 'Nothing matches' : 'No openings yet'));
      empty.append(
        el(
          'p',
          visible.length
            ? 'Try another word or show all kinds.'
            : role() === 'student'
              ? 'When your campus posts research spots or internships, they show up here and at the top of your searches.'
              : 'Post the first opening: a research spot, an internship with a local partner, or a summer program.',
        ),
      );
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(...shown.map((p) => postCard(p, () => renderBoard(body))));
  };
  paint();
  body.replaceChildren(bar, list);
}

async function renderMine(body) {
  body.replaceChildren(loading('Loading your posts…'));
  try {
    const uid = getState().user?.id;
    const posts = (await loadPosts(true)).filter((p) => p.author_id === uid);
    if (!posts.length) {
      const empty = el('div', null, 'empty-result');
      empty.append(icon('pen'), el('h3', 'You haven’t posted yet'), el('p', 'Post a research spot or opening in a few minutes. Students see it first in their searches.'));
      return body.replaceChildren(empty);
    }
    const list = el('div', null, 'campus-posts');
    list.append(...posts.map((p) => postCard(p, () => renderMine(body))));
    body.replaceChildren(list);
  } catch (err) {
    failed(body, err);
  }
}

function postCard(p, refresh) {
  const uid = getState().user?.id;
  const canEdit = role() === 'staff' || (role() === 'faculty' && p.author_id === uid);
  const counts = postsCache.counts.get(p.id) || {};
  const card = el('article', null, `campus-post${p.status === 'closed' ? ' closed' : ''}`);
  card.id = `post-${p.id}`;
  const top = el('div', null, 'card-head');
  top.append(el('span', KINDS[p.kind] || 'Opening', `kind kind-${p.kind}`));
  if (p.status === 'closed') top.append(el('span', 'Closed', 'tag-closed'));
  if (p.deadline) {
    const d = daysUntil(p.deadline);
    top.append(el('span', d < 0 ? `Deadline passed ${shortDate(p.deadline)}` : d === 0 ? 'Due today' : `Due ${shortDate(p.deadline)}`, `due${d >= 0 && d <= 7 ? ' soon' : ''}`));
  }
  card.append(top, el('h3', p.title), el('p', [p.org, p.location].filter(Boolean).join(', '), 'campus-org'));
  card.append(el('p', p.description, 'campus-desc'));
  const facts = el('dl', null, 'campus-facts');
  for (const [label, v] of [['Who can apply', p.who], ['Pay', p.pay], ['How to apply', p.how_to_apply]]) {
    if (!v) continue;
    const d = el('div');
    d.append(el('dt', label), el('dd', v));
    facts.append(d);
  }
  if (facts.children.length) card.append(facts);

  const actions = el('div', null, 'row-actions');
  const link = safeLink(p.url);
  if (link) {
    const a = el('a', 'Open the listing', 'button small');
    a.href = link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    actions.append(a);
  }
  if (p.contact_email) {
    const a = el('a', 'Email the contact', 'button small ghost');
    a.href = `mailto:${encodeURIComponent(p.contact_email).replace('%40', '@')}?subject=${encodeURIComponent(p.title)}`;
    actions.append(a);
  }
  if (role() === 'student' && p.status === 'open') {
    const on = !!counts.mine;
    const b = el('button', on ? 'Interested ✓' : 'I’m interested', `button small ${on ? 'ghost' : 'gold'}`);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await rpc('school_post_interested', { p_post: p.id, p_on: !on });
        if (!on) {
          const r = track({ id: `campus:${p.id}`, title: `${p.title}, ${p.org}`, url: link || '' });
          toast(r === 'added' ? 'Added to your Applications. The poster only sees how many students are interested.' : 'Marked as interested.');
        }
        postsCache.at = 0;
        await loadPosts(true);
        card.replaceWith(postCard(postsCache.posts.find((x) => x.id === p.id) || p, refresh));
      } catch (err) {
        b.disabled = false;
        toast(err.message);
      }
    });
    actions.append(b);
  }
  if (canEdit) {
    const meta = el('span', typeof counts.interested === 'number' ? `${counts.interested} interested` : '', 'campus-interest');
    const edit = el('button', 'Edit', 'button small ghost');
    edit.type = 'button';
    edit.addEventListener('click', () => postDialog(p, refresh));
    const toggle = el('button', p.status === 'open' ? 'Close' : 'Reopen', 'button small ghost');
    toggle.type = 'button';
    toggle.addEventListener('click', async () => {
      toggle.disabled = true;
      const { error } = await getDb().from('school_posts').update({ status: p.status === 'open' ? 'closed' : 'open' }).eq('id', p.id);
      if (error) {
        toggle.disabled = false;
        return toast(error.message);
      }
      toast(p.status === 'open' ? 'Closed. Students no longer see it.' : 'Reopened.');
      refresh();
    });
    const del = el('button', 'Delete', 'button small ghost danger');
    del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm(`Delete “${p.title}”? This can’t be undone.`)) return;
      const { error } = await getDb().from('school_posts').delete().eq('id', p.id);
      if (error) return toast(error.message);
      toast('Deleted.');
      refresh();
    });
    actions.append(edit, toggle, del, meta);
  }
  card.append(actions);
  return card;
}

function postDialog(post = null, refresh = () => showCampus(location.hash.split('/')[1] || '')) {
  const body = openDialog(post ? 'Edit opening' : 'Post an opening', [
    'Students at your school see it on the campus board and at the top of their searches.',
  ]);
  const form = el('form', null, 'stack campus-form');
  form.noValidate = true;
  const field = (label, control, hint) => {
    const l = el('label', null, 'field');
    l.append(el('span', label, 'field-label'), control);
    if (hint) l.append(el('span', hint, 'fine'));
    return l;
  };
  const input = (name, attrs = {}) => Object.assign(el('input'), { name, ...attrs });
  const kind = el('select');
  kind.name = 'kind';
  for (const [k, label] of Object.entries(KINDS)) kind.append(Object.assign(el('option', label), { value: k }));
  const desc = Object.assign(el('textarea'), { name: 'description', rows: 4, maxLength: 2000, required: true });
  const how = Object.assign(el('textarea'), { name: 'how_to_apply', rows: 2, maxLength: 600 });
  const f = {
    kind,
    title: input('title', { maxLength: 140, required: true, placeholder: 'e.g. Undergraduate research assistant, imaging' }),
    org: input('org', { maxLength: 120, required: true, placeholder: 'Lab, department or employer' }),
    description: desc,
    who: input('who', { maxLength: 200, placeholder: 'e.g. Sophomores and juniors in engineering or biology' }),
    pay: input('pay', { maxLength: 80, placeholder: 'e.g. $16/hour, course credit, or stipend' }),
    location: input('location', { maxLength: 120, placeholder: 'e.g. Hanover, NH or Remote' }),
    deadline: input('deadline', { type: 'date' }),
    how_to_apply: how,
    url: input('url', { type: 'url', maxLength: 2000, placeholder: 'https://…' }),
    contact_email: input('contact_email', { type: 'email', maxLength: 200, placeholder: 'you@school.edu' }),
  };
  if (post) for (const [k, c] of Object.entries(f)) c.value = post[k] || '';
  else f.contact_email.value = getState().user?.email || '';
  const two = (a, b) => {
    const row = el('div', null, 'inline-fields');
    row.append(a, b);
    return row;
  };
  const save = el('button', post ? 'Save changes' : 'Post it', 'button gold');
  form.append(
    two(field('Kind', f.kind), field('Deadline', f.deadline)),
    field('Title', f.title),
    two(field('Lab, department or employer', f.org), field('Where', f.location)),
    field('What the student will do', f.description),
    two(field('Who can apply', f.who), field('Pay', f.pay)),
    field('How to apply', f.how_to_apply),
    two(field('Link to the listing', f.url, 'Optional. Must start with https://'), field('Contact email', f.contact_email)),
    save,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelector('.form-error')?.remove();
    const row = Object.fromEntries(Object.entries(f).map(([k, c]) => [k, c.value.trim() || null]));
    const problem =
      !row.title || row.title.length < 3
        ? 'Add a title.'
        : !row.org || row.org.length < 2
          ? 'Add the lab, department or employer.'
          : !row.description || row.description.length < 10
            ? 'Describe what the student will do.'
            : row.url && !/^https:\/\//.test(row.url)
              ? 'The link must start with https://'
              : '';
    if (problem) return form.append(el('p', problem, 'form-error'));
    save.disabled = true;
    save.textContent = 'Saving…';
    const db = getDb();
    const { error } = post
      ? await db.from('school_posts').update(row).eq('id', post.id)
      : await db.from('school_posts').insert({ ...row, school_id: school().id, author_id: getState().user.id });
    if (error) {
      save.disabled = false;
      save.textContent = post ? 'Save changes' : 'Post it';
      return form.append(el('p', error.message || 'Couldn’t save. Try again.', 'form-error'));
    }
    closeDialog();
    toast(post ? 'Saved.' : 'Posted. Students at your school can see it now.');
    postsCache.at = 0;
    refresh();
  });
  body.append(form);
  f.title.focus();
}

// ---- Overview (staff) ------------------------------------------------------------------
let lastDashboard = null;
async function renderOverview(body, days = 90) {
  body.replaceChildren(loading('Adding up your students’ activity…'));
  let d;
  try {
    d = await rpc('school_dashboard', { p_days: days });
    lastDashboard = d;
  } catch (err) {
    return failed(body, err);
  }
  const t = d.totals || {};
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

  const controls = el('div', null, 'campus-controls');
  const range = el('select');
  range.setAttribute('aria-label', 'Time period');
  for (const [v, label] of [[30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months']]) range.append(Object.assign(el('option', label), { value: v }));
  range.value = String(days);
  range.addEventListener('change', () => renderOverview(body, Number(range.value)));
  const exp = el('button', null, 'button small ghost');
  exp.type = 'button';
  exp.append(icon('download'), el('span', 'Export CSV'));
  exp.addEventListener('click', () => exportDashboard(d));
  controls.append(range, exp);

  const tiles = el('div', null, 'campus-tiles');
  const tile = (label, value, note, gold = false) => {
    const box = el('div', null, `campus-tile${gold ? ' gold' : ''}`);
    box.append(el('span', label), el('strong', value));
    if (note) box.append(el('small', note));
    return box;
  };
  tiles.append(
    tile('Active students', num(t.active), `of ${num(d.people?.students)} who joined, ${num(d.school?.seats)} seats`),
    tile('Professors emailed', num(t.emails), `${num(t.replies)} replies`),
    tile('Reply rate', pct(t.replies, t.emails), 'replies per email sent'),
    tile('Applications', num(t.applied), `${num(t.scouts)} Local Scout searches`),
    tile('Interviews', num(t.interviews), `${num(t.studentsWithInterview)} students`),
    tile('Students with an offer', num(t.studentsWithOffer), `${num(t.offers)} offers`, true),
  );

  const chart = weeklyChart(d.weekly || []);
  const credits = d.credits || {};
  const usage = el('div', null, 'campus-usage');
  const used = credits.pool ? Math.min(100, Math.round((credits.used / credits.pool) * 100)) : 0;
  usage.append(
    el('h3', 'AI allowance this month'),
    el('p', `${num(credits.used)} of ${num(credits.pool)} credits used (${used}%). Each student can use up to ${num(credits.perStudent)} a month. It refills on the 1st.`, 'fine'),
  );
  const meter = el('div', null, 'campus-meter');
  meter.setAttribute('role', 'meter');
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', '100');
  meter.setAttribute('aria-valuenow', String(used));
  meter.setAttribute('aria-label', 'AI allowance used');
  const fill = el('span');
  fill.style.width = `${used}%`;
  meter.append(fill);
  usage.append(meter);
  const roadmap = d.roadmap ? ` ${num(d.roadmap.students)} students have a 12-month roadmap and finished ${num(d.roadmap.steps)} steps in this period.` : '';
  const plan = el('p', `${d.school?.plan ? d.school.plan[0].toUpperCase() + d.school.plan.slice(1) : ''} plan, ${shortDate(d.school?.startsOn)} to ${shortDate(d.school?.endsOn)}. ${num(d.people?.faculty)} faculty and ${num(d.people?.staff)} staff. ${num(d.board?.open)} open posts with ${num(d.board?.interested)} interested students.${roadmap}`, 'fine');
  usage.append(plan);

  const tables = el('div', null, 'campus-tables');
  tables.append(groupTable('By major', d.byMajor || []), groupTable('By class year', d.byYear || []));
  const note = el('p', 'Majors and years with fewer than 5 students are folded into “Smaller groups”, or left out if that group is also under 5. Students’ names, emails and documents are never shown here.', 'fine campus-privacy');
  body.replaceChildren(controls, tiles, chart, usage, tables, note);
}

function weeklyChart(weeks) {
  const box = el('section', null, 'campus-chart');
  const head = el('div', null, 'campus-chart-head');
  head.append(el('h3', 'Week by week'));
  const metrics = [['active', 'Active students'], ['emails', 'Professors emailed'], ['applied', 'Applications'], ['interviews', 'Interviews']];
  const pick = el('select');
  pick.setAttribute('aria-label', 'What to show');
  for (const [k, label] of metrics) pick.append(Object.assign(el('option', label), { value: k }));
  head.append(pick);
  const plot = el('div', null, 'campus-plot');
  const tip = el('div', null, 'campus-tip');
  tip.hidden = true;
  const table = el('details', null, 'campus-chart-table');
  box.append(head, plot, table);
  const paint = () => {
    const k = pick.value;
    const label = metrics.find(([m]) => m === k)[1];
    if (!weeks.length) {
      plot.replaceChildren(el('p', 'Activity shows up here once students start using Internium.', 'fine'));
      table.replaceChildren();
      return;
    }
    const max = Math.max(1, ...weeks.map((w) => w[k] || 0));
    // Drawn at the real width, so labels stay readable on a phone.
    const W = Math.max(300, Math.round(plot.clientWidth || 640));
    const H = W < 500 ? 170 : 210;
    const pad = { l: 34, r: 8, t: 10, b: 26 };
    const bw = (W - pad.l - pad.r) / weeks.length;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${label} each week`);
    const mk = (tag, attrs) => {
      const n = document.createElementNS(ns, tag);
      for (const [a, v] of Object.entries(attrs)) n.setAttribute(a, v);
      return n;
    };
    const y = (v) => H - pad.b - ((H - pad.t - pad.b) * v) / max;
    for (const v of [0, Math.round(max / 2), max]) {
      svg.append(mk('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: 'grid' }));
      const t = mk('text', { x: pad.l - 6, y: y(v) + 4, class: 'axis', 'text-anchor': 'end' });
      t.textContent = v.toLocaleString();
      svg.append(t);
    }
    weeks.forEach((w, i) => {
      const v = w[k] || 0;
      const x = pad.l + i * bw + Math.min(6, bw * 0.15);
      const width = Math.max(2, bw - Math.min(12, bw * 0.3));
      const top = y(v);
      const h = Math.max(v ? 2 : 0, H - pad.b - top);
      const r = Math.min(4, width / 2, h);
      const d = `M${x},${H - pad.b} V${top + r} Q${x},${top} ${x + r},${top} H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${H - pad.b} Z`;
      const bar = mk('path', { d, class: i === weeks.length - 1 ? 'bar last' : 'bar' });
      const hit = mk('rect', { x: pad.l + i * bw, y: pad.t, width: bw, height: H - pad.t - pad.b, class: 'hit', tabindex: '0' });
      hit.setAttribute('aria-label', `Week of ${shortDate(w.week)}: ${v.toLocaleString()} ${label.toLowerCase()}`);
      const show = () => {
        tip.replaceChildren(el('strong', v.toLocaleString()), el('span', `${label.toLowerCase()}, week of ${shortDate(w.week)}`));
        tip.hidden = false;
        const rect = plot.getBoundingClientRect();
        const px = ((pad.l + i * bw + bw / 2) / W) * rect.width;
        tip.style.left = `${Math.min(rect.width - 90, Math.max(90, px))}px`;
        // Above the bar, or inside the plot when the bar reaches the top.
        const yPx = (top / H) * rect.height;
        tip.style.top = `${Math.max(64, yPx - 8)}px`;
        bar.classList.add('on');
      };
      const hide = () => {
        tip.hidden = true;
        bar.classList.remove('on');
      };
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('focus', show);
      hit.addEventListener('mouseleave', hide);
      hit.addEventListener('blur', hide);
      svg.append(bar, hit);
      const every = Math.ceil(weeks.length / Math.max(3, Math.floor((W - pad.l) / 56)));
      if (i % every === 0) {
        const t = mk('text', { x: pad.l + i * bw + bw / 2, y: H - 8, class: 'axis', 'text-anchor': 'middle' });
        t.textContent = new Date(`${w.week}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
        svg.append(t);
      }
    });
    plot.replaceChildren(svg, tip);
    const tbl = el('table', null, 'campus-table');
    const hr = el('tr');
    hr.append(el('th', 'Week of'), ...metrics.map(([, l]) => el('th', l)));
    tbl.append(el('thead'), el('tbody'));
    tbl.tHead.append(hr);
    for (const w of weeks) {
      const tr = el('tr');
      tr.append(el('td', shortDate(w.week)), ...metrics.map(([m]) => el('td', num(w[m] || 0))));
      tbl.tBodies[0].append(tr);
    }
    table.replaceChildren(el('summary', 'Show as a table'), tbl);
  };
  pick.addEventListener('change', paint);
  let width = 0;
  const resize = new ResizeObserver(() => {
    if (!box.isConnected) return resize.disconnect();
    if (Math.abs(plot.clientWidth - width) > 24) {
      width = plot.clientWidth;
      paint();
    }
  });
  resize.observe(plot);
  return box;
}

function groupTable(title, rows) {
  const box = el('section', null, 'campus-group');
  box.append(el('h3', title));
  if (!rows.length) {
    box.append(el('p', 'Shown once at least 5 students share a group.', 'fine'));
    return box;
  }
  const t = el('table', null, 'campus-table');
  const head = el('tr');
  for (const h of ['', 'Students', 'Active', 'Emails', 'Replies', 'Applied', 'Interviews', 'Offers']) head.append(el('th', h));
  t.append(el('thead'), el('tbody'));
  t.tHead.append(head);
  for (const r of rows) {
    const tr = el('tr', null, r.name === 'Smaller groups' ? 'folded' : '');
    tr.append(el('th', r.name));
    for (const k of ['students', 'active', 'emails', 'replies', 'applied', 'interviews', 'offers']) tr.append(el('td', num(r[k])));
    t.tBodies[0].append(tr);
  }
  const wrap = el('div', null, 'table-scroll');
  wrap.append(t);
  box.append(wrap);
  return box;
}

// ---- Local employers (staff) ----------------------------------------------------------
async function renderEmployers(body) {
  body.replaceChildren(loading('Loading local employers…'));
  let d;
  try {
    d = lastDashboard || (await rpc('school_dashboard', { p_days: 365 }));
  } catch (err) {
    return failed(body, err);
  }
  const rows = d.employers || [];
  const intro = el('p', 'Nearby employers your students found with Local Scout, saved or applied to. Use it to decide who to invite to a career fair or ask about internships. Counts are students, not clicks; anything under 3 shows as “under 3”.', 'campus-lead');
  const controls = el('div', null, 'campus-controls');
  const exp = el('button', null, 'button small ghost');
  exp.type = 'button';
  exp.append(icon('download'), el('span', 'Export CSV'));
  exp.addEventListener('click', () =>
    downloadCsv(`internium-employers-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['Employer', 'City', 'State', 'Students who found it', 'Saved', 'Applied'],
      ...rows.map((r) => [r.employer, r.city, r.state, r.found ?? 'under 3', r.saved ?? 'under 3', r.applied ?? 'under 3']),
    ]),
  );
  exp.disabled = !rows.length;
  controls.append(exp);
  if (!rows.length) {
    const empty = el('div', null, 'empty-result');
    empty.append(icon('briefcase'), el('h3', 'No employers to show yet'), el('p', 'An employer appears once at least 3 of your students have found, saved or applied to it.'));
    return body.replaceChildren(intro, empty);
  }
  const top = Math.max(1, ...rows.map((r) => r.students || 0));
  const t = el('table', null, 'campus-table employers');
  const head = el('tr');
  for (const h of ['Employer', 'Where', 'Students', 'Found', 'Saved', 'Applied']) head.append(el('th', h));
  t.append(el('thead'), el('tbody'));
  t.tHead.append(head);
  for (const r of rows) {
    const tr = el('tr');
    tr.append(el('th', r.employer), el('td', [r.city, r.state].filter(Boolean).join(', ') || '—'));
    const reach = el('td', null, 'reach');
    const bar = el('span');
    bar.style.width = `${Math.round(((r.students || 0) / top) * 100)}%`;
    const inner = el('div');
    inner.append(bar, el('em', num(r.students)));
    reach.append(inner);
    tr.append(reach);
    for (const k of ['found', 'saved', 'applied']) tr.append(el('td', r[k] == null ? 'under 3' : num(r[k]), r[k] == null ? 'muted' : ''));
    t.tBodies[0].append(tr);
  }
  const wrap = el('div', null, 'table-scroll');
  wrap.append(t);
  body.replaceChildren(intro, controls, wrap);
}

// ---- People (staff) ---------------------------------------------------------------------
async function renderPeople(body) {
  body.replaceChildren(loading('Loading faculty and staff…'));
  let people;
  try {
    people = (await rpc('school_people')) || [];
  } catch (err) {
    return failed(body, err);
  }
  const intro = el('p', 'Faculty can post openings and see how many students are interested in their own posts. Staff also see the dashboard and employers, and manage this list. Students join by signing in with a school email; they don’t need to be added.', 'campus-lead');
  const form = el('form', null, 'campus-add');
  const email = Object.assign(el('input'), { type: 'email', required: true, placeholder: 'name@school.edu', maxLength: 200 });
  email.setAttribute('aria-label', 'Email address');
  const which = el('select');
  which.setAttribute('aria-label', 'Role');
  for (const [v, l] of [['faculty', 'Faculty'], ['staff', 'Staff']]) which.append(Object.assign(el('option', l), { value: v }));
  const add = el('button', 'Add', 'button');
  form.append(email, which, add);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    add.disabled = true;
    try {
      await rpc('school_set_role', { p_email: email.value.trim(), p_role: which.value });
      toast(`${email.value.trim()} added as ${which.value}. They get access next time they sign in.`);
      renderPeople(body);
    } catch (err) {
      add.disabled = false;
      toast(err.message);
    }
  });
  const list = el('ul', null, 'campus-people');
  for (const p of people) {
    const li = el('li');
    const who = el('div');
    who.append(el('strong', p.email), el('span', p.joined ? 'Signed in' : 'Hasn’t signed in yet', 'fine'));
    const r = el('span', p.role === 'staff' ? 'Staff' : 'Faculty', `kind kind-${p.role}`);
    const rm = el('button', 'Remove', 'button small ghost');
    rm.type = 'button';
    rm.addEventListener('click', async () => {
      if (!confirm(`Remove ${p.email}? If they signed in with a school email they stay on as a student.`)) return;
      try {
        await rpc('school_set_role', { p_email: p.email, p_role: null });
        renderPeople(body);
      } catch (err) {
        toast(err.message);
      }
    });
    li.append(who, r, rm);
    list.append(li);
  }
  body.replaceChildren(codeCard(), intro, form, list);
}

/** The students' access code, for staff to share and change. */
function codeCard() {
  const box = el('section', null, 'campus-code');
  const text = el('div');
  text.append(el('h3', 'Your students’ access code'), el('p', 'Students enter this once, after signing in with your school email. Share it only with your students; if it gets out, make a new one. Students who already joined stay.', 'fine'));
  const code = el('strong', '••••-••••', 'campus-code-value');
  const actions = el('div', null, 'row-actions');
  const show = el('button', 'Show', 'button small ghost');
  const copy = el('button', 'Copy', 'button small ghost');
  const change = el('button', 'Make a new code', 'button small ghost');
  for (const b of [show, copy, change]) b.type = 'button';
  let value = '';
  const load = async (rotate = false) => {
    value = await rpc('school_join_code', { p_rotate: rotate });
    code.textContent = value;
  };
  show.addEventListener('click', () => load().catch((e) => toast(e.message)));
  copy.addEventListener('click', async () => {
    try {
      if (!value) await load();
      await navigator.clipboard.writeText(value);
      toast('Code copied.');
    } catch (e) {
      toast(e.message);
    }
  });
  change.addEventListener('click', async () => {
    if (!confirm('Make a new access code? The old one stops working for new students.')) return;
    try {
      await load(true);
      toast('New code ready. Share it with your students.');
    } catch (e) {
      toast(e.message);
    }
  });
  actions.append(show, copy, change);
  box.append(text, code, actions);
  return box;
}

// ---- Export ------------------------------------------------------------------------------
function csvCell(v) {
  const s = String(v ?? '');
  // Keep spreadsheet apps from treating a cell as a formula.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function downloadCsv(name, rows) {
  const blob = new Blob([rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportDashboard(d) {
  const t = d.totals || {};
  const rows = [
    ['Internium outcomes', d.school?.name, `since ${d.since}`],
    [],
    ['Measure', 'Value'],
    ['Students who joined', d.people?.students],
    ['Active students', t.active],
    ['Professors emailed', t.emails],
    ['Replies', t.replies],
    ['Applications', t.applied],
    ['Interviews', t.interviews],
    ['Students with an interview', t.studentsWithInterview],
    ['Offers', t.offers],
    ['Students with an offer', t.studentsWithOffer],
    ['Local Scout searches', t.scouts],
    [],
    ['Week of', 'Active students', 'Emails', 'Replies', 'Applications', 'Interviews', 'Offers'],
    ...(d.weekly || []).map((w) => [w.week, w.active, w.emails, w.replies, w.applied, w.interviews, w.offers]),
  ];
  for (const [title, list] of [['Major', d.byMajor], ['Class year', d.byYear]]) {
    rows.push([], [title, 'Students', 'Active', 'Emails', 'Replies', 'Applications', 'Interviews', 'Offers']);
    for (const r of list || []) rows.push([r.name, r.students, r.active, r.emails, r.replies, r.applied, r.interviews, r.offers]);
  }
  downloadCsv(`internium-outcomes-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  toast('Downloaded. It opens in Excel, Numbers or Google Sheets.');
}


/** "From your campus": up to three open campus posts matching a search, linking to the board. */
export async function paintCampusStrip(node, query = '') {
  if (!node) return;
  const s = school();
  const posts = s?.active ? await campusMatches(query, 3) : [];
  if (!posts.length) {
    node.hidden = true;
    node.replaceChildren();
    return;
  }
  const head = el('div', null, 'campus-strip-head');
  const h = el('h3');
  h.append(icon('campus'), el('span', `From ${s.name}`));
  const all = el('a', 'See the campus board', 'link-button');
  all.href = '#campus/board';
  head.append(h, all);
  const list = el('ul', null, 'campus-strip-list');
  for (const p of posts) {
    const li = el('li');
    const a = el('a');
    a.href = '#campus/board';
    a.append(el('strong', p.title), el('span', [p.org, p.location].filter(Boolean).join(', ')));
    li.append(a);
    const tags = el('div', null, 'campus-strip-tags');
    tags.append(el('span', KINDS[p.kind] || 'Opening', `kind kind-${p.kind}`));
    if (p.deadline) tags.append(el('span', `Due ${shortDate(p.deadline)}`, 'due'));
    li.append(tags);
    list.append(li);
  }
  node.replaceChildren(head, list);
  node.hidden = false;
}

/** "Your school gives you Pro": the access code prompt for students whose email matches a school. */
export function inviteBox() {
  const inv = getState().schoolInvite;
  if (!inv) return null;
  const box = el('section', null, 'school-invite');
  const h = el('h2');
  h.append(icon('campus'), el('span', `${inv.name} gives its students Internium Pro`));
  box.append(h);
  if (inv.full) {
    box.append(el('p', `All of ${inv.name}’s places are taken right now. Ask your career center about more seats.`, 'fine'));
    return box;
  }
  box.append(el('p', 'Enter your school’s access code to join. Your career or research office can give it to you.'));
  const form = el('form', null, 'school-invite-form');
  form.noValidate = true;
  const input = el('input');
  input.name = 'code';
  input.placeholder = 'e.g. 7F3A-90C2';
  input.autocomplete = 'off';
  input.autocapitalize = 'characters';
  input.spellcheck = false;
  input.maxLength = 20;
  input.setAttribute('aria-label', `${inv.name} access code`);
  const go = el('button', 'Join', 'button gold');
  const msg = el('p', null, 'form-error');
  msg.setAttribute('role', 'status');
  if (inv.locked) {
    input.disabled = go.disabled = true;
    msg.textContent = 'Too many tries today. Check the code with your career center and try again tomorrow.';
  } else if (inv.wrongCode) {
    msg.textContent = 'That code doesn’t match. Check it with your career or research office.';
  }
  form.append(input, go);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return (msg.textContent = 'Enter the code first.');
    go.disabled = true;
    msg.textContent = '';
    try {
      const r = await joinSchool(input.value);
      if (r?.role) {
        toast(`You’ve joined ${r.name}. Pro is on, and your campus board is under Campus.`);
        location.hash = '#campus';
        return;
      }
      if (r?.full) return;
      go.disabled = !!r?.locked;
      input.disabled = !!r?.locked;
      msg.textContent = r?.locked
        ? 'Too many tries today. Check the code with your career center and try again tomorrow.'
        : 'That code doesn’t match. Check it with your career or research office.';
    } catch (err) {
      go.disabled = false;
      msg.textContent = err.message;
    }
  });
  box.append(form, msg);
  return box;
}

export function paintSchoolInvite(node) {
  if (!node) return;
  const box = inviteBox();
  node.hidden = !box;
  node.replaceChildren(...(box ? box.childNodes : []));
}

// ---- Messages to groups of students (staff) ------------------------------------------
const CONDITIONS = [
  ['all', 'Everyone in the group'],
  ['no_applications', 'Haven’t applied anywhere yet'],
  ['no_outreach', 'Haven’t emailed a professor yet'],
  ['inactive_30', 'No activity in the last 30 days'],
  ['no_roadmap', 'Haven’t made a roadmap yet'],
];
const LINKS = [
  ['', 'No link'],
  ['#campus/board', 'Your campus board'],
  ['#ai/local', 'Local Scout'],
  ['#roadmap', 'Their roadmap'],
  ['#ai/interview', 'Interview practice'],
  ['url', 'A web page'],
];

async function renderMessages(body) {
  body.replaceChildren(loading('Loading messages…'));
  let d;
  let sent;
  try {
    [d, sent] = await Promise.all([lastDashboard ? Promise.resolve(lastDashboard) : rpc('school_dashboard', { p_days: 365 }), rpc('school_nudges_sent')]);
    lastDashboard = d;
  } catch (err) {
    return failed(body, err);
  }
  const intro = el('p', 'Write to a group of your students, for example juniors in Biology who haven’t applied anywhere yet. It appears on their Internium home page. You see how many it reached and read, never who. Groups must have at least 5 students.', 'campus-lead');
  const audience = { years: [], majors: [], condition: 'all' };
  const form = el('form', null, 'campus-compose');
  form.noValidate = true;

  const chipGroup = (label, names, key) => {
    const fs = el('fieldset', null, 'compose-chips');
    fs.append(el('legend', label));
    const row = el('div', null, 'chip-row');
    const all = el('button', 'All', 'chip');
    all.type = 'button';
    all.setAttribute('aria-pressed', 'true');
    const chips = names.map((n) => {
      const c = el('button', n, 'chip');
      c.type = 'button';
      c.setAttribute('aria-pressed', 'false');
      c.addEventListener('click', () => {
        const on = c.getAttribute('aria-pressed') !== 'true';
        c.setAttribute('aria-pressed', String(on));
        audience[key] = chips.filter((x) => x.getAttribute('aria-pressed') === 'true').map((x) => x.textContent);
        all.setAttribute('aria-pressed', String(!audience[key].length));
        refreshCount();
      });
      return c;
    });
    all.addEventListener('click', () => {
      chips.forEach((c) => c.setAttribute('aria-pressed', 'false'));
      audience[key] = [];
      all.setAttribute('aria-pressed', 'true');
      refreshCount();
    });
    row.append(all, ...chips);
    fs.append(row);
    if (!names.length) fs.append(el('p', 'Shown once at least 5 of your students share one.', 'fine'));
    return fs;
  };
  const named = (rows) => (rows || []).map((r) => r.name).filter((n) => n && n !== 'Smaller groups' && n !== 'Not set');
  const condition = el('select');
  condition.setAttribute('aria-label', 'Which students in the group');
  for (const [v, l] of CONDITIONS) condition.append(Object.assign(el('option', l), { value: v }));
  condition.addEventListener('change', () => ((audience.condition = condition.value), refreshCount()));
  const condField = el('label', null, 'field');
  condField.append(el('span', 'Who in the group', 'field-label'), condition);
  const count = el('p', null, 'compose-count');
  count.setAttribute('role', 'status');

  let timer;
  let reach = 0;
  function refreshCount() {
    clearTimeout(timer);
    count.textContent = 'Counting…';
    timer = setTimeout(async () => {
      try {
        const r = await rpc('school_nudge_preview', { p_audience: audience });
        reach = r.count;
        count.textContent = r.tooSmall ? 'Fewer than 5 students. Widen the group to send.' : `Reaches ${num(r.count)} students`;
        count.classList.toggle('warn', !!r.tooSmall);
        send.disabled = !!r.tooSmall;
      } catch (err) {
        count.textContent = err.message;
      }
    }, 250);
  }

  const title = Object.assign(el('input'), { name: 'title', maxLength: 90, placeholder: 'e.g. Summer research applications close soon' });
  const text = Object.assign(el('textarea'), { name: 'body', rows: 4, maxLength: 600, placeholder: 'Keep it short and specific. Say what to do this week.' });
  const left = el('span', '600 characters left', 'fine');
  text.addEventListener('input', () => (left.textContent = `${600 - text.value.length} characters left`));
  const linkPick = el('select');
  linkPick.setAttribute('aria-label', 'Link');
  for (const [v, l] of LINKS) linkPick.append(Object.assign(el('option', l), { value: v }));
  const url = Object.assign(el('input'), { type: 'url', placeholder: 'https://…', maxLength: 2000 });
  url.hidden = true;
  const linkLabel = Object.assign(el('input'), { maxLength: 40, placeholder: 'Button text, e.g. See openings' });
  linkPick.addEventListener('change', () => (url.hidden = linkPick.value !== 'url'));
  const days = el('select');
  days.setAttribute('aria-label', 'Show for');
  for (const [v, l] of [[7, 'One week'], [14, 'Two weeks'], [30, 'A month']]) days.append(Object.assign(el('option', l), { value: v }));
  days.value = '14';
  const field = (label, ...controls) => {
    const l = el('label', null, 'field');
    l.append(el('span', label, 'field-label'), ...controls);
    return l;
  };
  const send = el('button', 'Send message', 'button gold');
  const err = el('p', null, 'form-error');
  const who = el('div', null, 'compose-who');
  who.append(chipGroup('Class year', named(d.byYear), 'years'), chipGroup('Major', named(d.byMajor), 'majors'), condField, count);
  const what = el('div', null, 'compose-what');
  what.append(field('Title', title), field('Message', text, left), field('Link', linkPick, url), field('Button text', linkLabel), field('Show for', days));
  const actions = el('div', null, 'compose-actions');
  actions.append(send, err);
  form.append(el('h3', 'Who gets it'), who, el('h3', 'The message'), what, actions);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const link = linkPick.value === 'url' ? url.value.trim() : linkPick.value;
    if (title.value.trim().length < 3) return (err.textContent = 'Add a title.');
    if (text.value.trim().length < 10) return (err.textContent = 'Write a message of at least a sentence.');
    if (linkPick.value === 'url' && !/^https:\/\//.test(link)) return (err.textContent = 'The web page must start with https://');
    if (!confirm(`Send “${title.value.trim()}” to ${num(reach)} students?`)) return;
    send.disabled = true;
    try {
      const r = await rpc('school_send_nudge', { p_title: title.value, p_body: text.value, p_link: link || null, p_link_label: linkLabel.value || null, p_audience: audience, p_days: Number(days.value) });
      toast(`Sent to ${num(r.sent)} students. It’s on their home page now.`);
      renderMessages(body);
    } catch (e2) {
      send.disabled = false;
      err.textContent = e2.message;
    }
  });
  refreshCount();

  const list = el('section', null, 'campus-sent');
  list.append(el('h3', 'Sent'));
  if (!sent?.length) list.append(el('p', 'Nothing sent yet.', 'fine'));
  for (const n of sent || []) {
    const row = el('article', null, 'sent-row');
    const t = el('div');
    const aud = n.audience || {};
    const describe = [
      aud.years?.length ? aud.years.join(', ') : 'All years',
      aud.majors?.length ? aud.majors.join(', ') : 'all majors',
      (CONDITIONS.find(([k]) => k === (aud.condition || 'all')) || [])[1]?.toLowerCase(),
    ].filter(Boolean).join('; ');
    t.append(el('strong', n.title), el('span', `${shortDate(n.created_at)}. ${describe}.`, 'fine'));
    const stats = el('dl', null, 'sent-stats');
    for (const [k, v] of [['Reached', num(n.reached)], ['Read', n.reached ? `${Math.round((n.read / n.reached) * 100)}%` : '—'], ['Opened link', n.link ? (n.reached ? `${Math.round((n.clicked / n.reached) * 100)}%` : '—') : 'No link']]) {
      const x = el('div');
      x.append(el('dt', k), el('dd', v));
      stats.append(x);
    }
    row.append(t, stats);
    list.append(row);
  }
  body.replaceChildren(intro, form, list);
}

// ---- Messages on a student's Home page ------------------------------------------------
let nudgeCache = { at: 0, list: [] };
const seenThisVisit = new Set();
export async function paintNudges(node) {
  if (!node) return;
  const s = school();
  if (!s?.active || s.role !== 'student') {
    node.hidden = true;
    return;
  }
  if (Date.now() - nudgeCache.at > 60000) nudgeCache = { at: Date.now(), list: await myNudges() };
  const list = nudgeCache.list;
  node.hidden = !list.length;
  node.replaceChildren(
    ...list.map((n) => {
      const card = el('article', null, 'nudge');
      const top = el('div', null, 'nudge-top');
      top.append(el('span', `From ${n.school}`, 'nudge-from'));
      const x = el('button', null, 'nudge-close');
      x.type = 'button';
      x.setAttribute('aria-label', `Dismiss “${n.title}”`);
      x.append(icon('x'));
      x.addEventListener('click', () => {
        markNudge(n.id, 'dismiss');
        nudgeCache.list = nudgeCache.list.filter((m) => m.id !== n.id);
        paintNudges(node);
      });
      top.append(x);
      card.append(top, el('h3', n.title), el('p', n.body));
      if (n.link) {
        const external = n.link.startsWith('https://');
        const a = el('a', n.linkLabel || (external ? 'Open the page' : 'Open'), 'button small gold');
        a.href = external ? safeLink(n.link) || '#' : n.link;
        if (external) {
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        a.addEventListener('click', () => markNudge(n.id, 'click'));
        card.append(a);
      }
      if (!seenThisVisit.has(n.id)) {
        seenThisVisit.add(n.id);
        markNudge(n.id, 'seen');
      }
      return card;
    }),
  );
}
