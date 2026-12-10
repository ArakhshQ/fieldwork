// The owner's admin page: school requests, contracts, active schools, the student pilot and AI costs.
// Everything goes through /api/admin, which checks that you're the owner.
import { mountBrandMarks } from './brand.js';
import { $, el, toast, openDialog, closeDialog, closeOnBackdrop } from './ui.js';
import { contractQuote, money } from './school-pricing.js';

const root = $('adm');
let token = '';
let data = { inquiries: [], contracts: [], schools: [] };
let me = {};
let pilots = null; // the student pilot's report, loaded when its tab opens
let tab = (location.hash || '#requests').slice(1);
let showAll = false;

const STATUS = { new: 'New', talking: 'Talking', contract: 'Contract drafted', won: 'Won', closed: 'Closed' };
const CSTATUS = { draft: 'Draft', sent: 'Waiting for signature', signed: 'Signed, ready to activate', active: 'Active', cancelled: 'Cancelled' };
const PLAN = { pilot: 'Pilot', department: 'Department', campus: 'Campus', custom: 'Custom' };
const day = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');
const num = (n) => Number(n || 0).toLocaleString('en-US');
const contractLink = (c) => `${location.origin}/contract/${c.token}`;

closeOnBackdrop($('dialog'));

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/admin/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || 'Something went wrong.');
  return out;
}

function message(title, text, action) {
  const box = el('section', null, 'adm-message card-surface');
  box.append(el('h1', title), el('p', text));
  if (action) box.append(action);
  root.replaceChildren(box);
}

async function start() {
  const config = await fetch('/api/config').then((r) => r.json()).catch(() => ({}));
  if (!config.accounts?.url || !window.supabase?.createClient) return message('Admin isn’t set up', 'Accounts aren’t switched on for this site yet.');
  const client = window.supabase.createClient(config.accounts.url, config.accounts.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'implicit' },
  });
  const { data: s } = await client.auth.getSession();
  token = s?.session?.access_token || '';
  client.auth.onAuthStateChange((_e, session) => (token = session?.access_token || token));
  if (!token) {
    const a = el('a', 'Open Internium and sign in', 'button');
    a.href = '/';
    return message('Sign in first', 'Sign in to Internium with your owner account, then come back to this page.', a);
  }
  try {
    me = await api('me');
  } catch (err) {
    return message('No access', err.message);
  }
  await refresh();
}

async function refresh() {
  try {
    data = await api('overview');
  } catch (err) {
    return message('Couldn’t load', err.message);
  }
  render();
}

window.addEventListener('hashchange', () => {
  tab = location.hash.slice(1) || 'requests';
  render();
});

function render() {
  const head = el('header', null, 'adm-head');
  head.append(el('h1', tab === 'pilot' ? 'Student pilot' : 'Schools admin'));
  const waiting = data.contracts.filter((c) => c.status === 'signed').length;
  const out = data.contracts.filter((c) => c.status === 'sent').length;
  const yearly = data.contracts.filter((c) => ['signed', 'active'].includes(c.status)).reduce((s, c) => s + c.price_per_year, 0);
  const stats = el('div', null, 'adm-stats');
  for (const [label, value, note] of [
    ['New requests', data.inquiries.filter((i) => i.status === 'new').length, `${data.inquiries.length} in all`],
    ['Waiting for signature', out, 'contracts sent'],
    ['Ready to activate', waiting, 'signed contracts'],
    ['Active schools', data.schools.filter((s) => s.active).length, `${num(data.schools.reduce((n, s) => n + Number(s.students || 0), 0))} students joined`],
    ['Signed yearly revenue', money(yearly), 'signed and active contracts'],
  ]) {
    const d = el('div', null, 'adm-stat');
    d.append(el('span', label), el('strong', String(value)), el('small', note));
    stats.append(d);
  }
  const nav = el('nav', null, 'campus-tabs');
  for (const [k, label] of [['requests', 'Requests'], ['contracts', 'Contracts'], ['schools', 'Schools'], ['pilot', 'Student pilot']]) {
    const a = el('a', label);
    a.href = `#${k}`;
    if (k === tab) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  const body = el('div', null, 'adm-body');
  ({ requests: renderRequests, contracts: renderContracts, schools: renderSchools, pilot: renderPilot }[tab] || renderRequests)(body);
  root.replaceChildren(head, ...(tab === 'pilot' ? [] : [stats]), nav, body);
}

// ---- Requests --------------------------------------------------------------------
function renderRequests(body) {
  const tools = el('div', null, 'adm-tools');
  const all = el('label', null, 'adm-toggle');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = showAll;
  box.addEventListener('change', () => ((showAll = box.checked), render()));
  all.append(box, el('span', 'Show won and closed requests'));
  const blank = el('button', 'New contract without a request', 'button small ghost');
  blank.type = 'button';
  blank.addEventListener('click', () => contractEditor());
  tools.append(all, blank);
  const list = data.inquiries.filter((i) => showAll || !['won', 'closed'].includes(i.status));
  if (!list.length) {
    body.append(tools, el('p', 'No open requests. New ones from the For Schools page show up here.', 'adm-empty'));
    return;
  }
  const cards = el('div', null, 'adm-list');
  for (const i of list) {
    const card = el('article', null, 'adm-card');
    const top = el('div', null, 'adm-card-top');
    const title = el('div');
    title.append(el('h3', i.school), el('p', [i.name, i.role].filter(Boolean).join(', '), 'adm-sub'));
    const status = el('select');
    status.setAttribute('aria-label', `Status for ${i.school}`);
    for (const [k, v] of Object.entries(STATUS)) status.append(Object.assign(el('option', v), { value: k }));
    status.value = i.status;
    status.addEventListener('change', async () => {
      try {
        await api(`inquiries/${i.id}`, { method: 'PATCH', body: { status: status.value } });
        i.status = status.value;
        toast('Saved.');
      } catch (err) {
        toast(err.message);
      }
    });
    top.append(title, status);
    const facts = el('dl', null, 'adm-facts');
    const fact = (k, v, link) => {
      if (!v) return;
      const d = el('div');
      const dd = el('dd');
      if (link) {
        const a = el('a', v);
        a.href = link;
        dd.append(a);
      } else dd.textContent = v;
      d.append(el('dt', k), dd);
      facts.append(d);
    };
    fact('Email', i.email, `mailto:${i.email}`);
    fact('Undergraduates', i.students);
    fact('Received', day(i.created_at));
    card.append(top, facts);
    if (i.message) card.append(el('blockquote', i.message, 'adm-quote'));
    const notes = el('textarea');
    notes.rows = 2;
    notes.placeholder = 'Your notes (only you see these)';
    notes.value = i.notes || '';
    notes.setAttribute('aria-label', `Notes on ${i.school}`);
    notes.addEventListener('change', async () => {
      try {
        await api(`inquiries/${i.id}`, { method: 'PATCH', body: { notes: notes.value } });
        i.notes = notes.value;
        toast('Notes saved.');
      } catch (err) {
        toast(err.message);
      }
    });
    const actions = el('div', null, 'row-actions');
    const draft = el('button', 'Draft a contract', 'button small gold');
    draft.type = 'button';
    draft.addEventListener('click', () => contractEditor(null, fromInquiry(i)));
    const reply = el('a', 'Reply by email', 'button small ghost');
    reply.href = `mailto:${i.email}?subject=${encodeURIComponent(`Internium for ${i.school}`)}`;
    actions.append(draft, reply);
    card.append(notes, actions);
    cards.append(card);
  }
  body.append(tools, cards);
}

/** Start a contract from a request, reading the plan they built on the page if there is one. */
function fromInquiry(i) {
  const msg = i.message || '';
  const custom = msg.match(/Custom plan for up to ([\d,]+) students/);
  const domain = (i.email || '').split('@')[1] || '';
  return {
    inquiryId: i.id,
    schoolName: i.school,
    contactName: i.name,
    contactEmail: i.email,
    staffEmail: i.email,
    domains: domain ? [domain] : [],
    plan: custom ? 'custom' : 'pilot',
    students: custom ? Number(custom[1].replace(/,/g, '')) : 100,
    years: /two-year/.test(msg) ? 2 : 1,
    small: Number(msg.match(/(\d+) × 10,000 extra/)?.[1] || 0),
    large: Number(msg.match(/(\d+) × 50,000 extra/)?.[1] || 0),
    launch: /launch support/i.test(msg),
  };
}

// ---- Contracts -------------------------------------------------------------------
function renderContracts(body) {
  const order = { signed: 0, sent: 1, draft: 2, active: 3, cancelled: 4 };
  const list = [...data.contracts].sort((a, b) => order[a.status] - order[b.status]);
  const tools = el('div', null, 'adm-tools');
  const blank = el('button', 'New contract', 'button small ghost');
  blank.type = 'button';
  blank.addEventListener('click', () => contractEditor());
  tools.append(blank);
  if (!list.length) {
    body.append(tools, el('p', 'No contracts yet. Draft one from a request.', 'adm-empty'));
    return;
  }
  const cards = el('div', null, 'adm-list');
  for (const c of list) {
    const card = el('article', null, `adm-card status-${c.status}`);
    const top = el('div', null, 'adm-card-top');
    const title = el('div');
    title.append(el('h3', c.school_name), el('p', `${PLAN[c.plan]} plan, up to ${num(c.seats)} students, ${day(c.starts_on)} to ${day(c.ends_on)}`, 'adm-sub'));
    top.append(title, el('span', CSTATUS[c.status], `adm-chip ${c.status}`));
    const facts = el('dl', null, 'adm-facts');
    for (const [k, v] of [
      ['Price', c.price_per_year ? `${money(c.price_per_year)} a year${c.years === 2 ? ' for 2 years' : ''}` : 'Free'],
      ['AI pool', `${num(c.pool_credits + c.extra_credits)} credits a month`],
      ['Domains', (c.domains || []).join(', ') || 'Not set'],
      ['Staff admin', c.staff_email || 'Not set'],
      ...(c.accepted_at ? [['Signed by', `${c.accepted_name}${c.accepted_title ? `, ${c.accepted_title}` : ''} on ${day(c.accepted_at)}`]] : []),
    ]) {
      const d = el('div');
      d.append(el('dt', k), el('dd', v));
      facts.append(d);
    }
    card.append(top, facts);
    const actions = el('div', null, 'row-actions');
    const button = (label, cls, fn) => {
      const b = el('button', label, `button small ${cls}`);
      b.type = 'button';
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await fn();
        } catch (err) {
          toast(err.message);
        } finally {
          b.disabled = false;
        }
      });
      actions.append(b);
    };
    if (c.status === 'signed') button('Activate school', 'gold', () => activate(c));
    if (c.status === 'draft') {
      button('Edit', 'ghost', async () => contractEditor(c));
      button('Send to school', 'gold', async () => {
        const sent = await api(`contracts/${c.id}/send`, { method: 'POST', body: {} });
        Object.assign(c, sent);
        render();
        sendDialog(c);
      });
    }
    if (c.status === 'sent') {
      button('Copy link', 'gold', async () => {
        await navigator.clipboard.writeText(contractLink(c));
        toast('Link copied. Send it to the school.');
      });
      button('Email the link', 'ghost', async () => sendDialog(c));
      button('Signed on paper', 'ghost', async () => paperDialog(c));
      button('Edit', 'ghost', async () => contractEditor(c));
    }
    if (['sent', 'signed', 'active'].includes(c.status)) {
      const a = el('a', 'Open contract', 'button small ghost');
      a.href = contractLink(c);
      a.target = '_blank';
      a.rel = 'noopener';
      actions.append(a);
    }
    if (['draft', 'sent', 'signed'].includes(c.status))
      button('Cancel', 'ghost danger', async () => {
        if (!confirm(`Cancel the contract with ${c.school_name}? Its link stops working.`)) return;
        await api(`contracts/${c.id}/cancel`, { method: 'POST', body: {} });
        await refresh();
      });
    card.append(actions);
    cards.append(card);
  }
  body.append(tools, cards);
}

function contractEditor(existing = null, prefill = {}) {
  const c = existing
    ? {
        schoolName: existing.school_name,
        contactName: existing.contact_name,
        contactEmail: existing.contact_email,
        staffEmail: existing.staff_email,
        domains: existing.domains,
        plan: existing.plan,
        students: existing.seats,
        small: existing.small_bundles,
        large: existing.large_bundles,
        launch: existing.launch_support,
        years: existing.years,
        startsOn: existing.starts_on,
        endsOn: existing.ends_on,
        priceOverride: '',
        paymentTerms: existing.payment_terms,
        governingLaw: existing.governing_law,
        provider: existing.provider,
        notes: existing.notes || '',
      }
    : { provider: me.provider, governingLaw: me.governingLaw, paymentTerms: 'Net 30 from invoice', startsOn: new Date().toISOString().slice(0, 10), plan: 'pilot', students: 100, years: 1, ...prefill };
  const body = openDialog(existing ? `Edit contract: ${existing.school_name}` : 'New contract', existing?.status === 'sent' ? ['Saving changes takes this contract back to a draft. Send it again so the school signs the new terms.'] : []);
  const form = el('form', null, 'adm-form');
  form.noValidate = true;
  const field = (label, name, type = 'text', opts = {}) => {
    const l = el('label', null, `field${opts.wide ? ' wide' : ''}`);
    let input;
    if (type === 'select') {
      input = el('select');
      for (const [v, t] of opts.options) input.append(Object.assign(el('option', t), { value: v }));
    } else if (type === 'textarea') {
      input = el('textarea');
      input.rows = 2;
    } else {
      input = el('input');
      input.type = type;
    }
    input.name = name;
    if (opts.placeholder) input.placeholder = opts.placeholder;
    const v = c[name];
    if (type === 'checkbox') input.checked = !!v;
    else input.value = Array.isArray(v) ? v.join(', ') : v ?? '';
    l.append(el('span', label, 'field-label'), input);
    if (opts.hint) l.append(el('span', opts.hint, 'fine'));
    form.append(l);
    return input;
  };
  form.append(el('h3', 'The school', 'adm-form-title'));
  field('School name', 'schoolName');
  field('Student email domains', 'domains', 'text', { placeholder: 'state.edu', hint: 'Students with these emails can join (with the access code).' });
  field('Contact name', 'contactName');
  field('Contact email', 'contactEmail', 'email');
  field('First staff admin email', 'staffEmail', 'email', { hint: 'Gets Campus office access and can add others.' });
  form.append(el('h3', 'The plan', 'adm-form-title'));
  const plan = field('Plan', 'plan', 'select', { options: [['pilot', 'Pilot (free, one semester)'], ['department', 'Department'], ['campus', 'Campus'], ['custom', 'Custom']] });
  const students = field('Students (custom plans)', 'students', 'number', { hint: '100 to 50,000' });
  const years = field('Agreement', 'years', 'select', { options: [['1', 'One year'], ['2', 'Two years (10% off)']] });
  const small = field('10,000-credit bundles', 'small', 'number');
  const large = field('50,000-credit bundles', 'large', 'number');
  const launch = field('Launch support ($750 a year)', 'launch', 'checkbox');
  form.append(el('h3', 'Dates and terms', 'adm-form-title'));
  field('Starts', 'startsOn', 'date');
  field('Ends', 'endsOn', 'date', { hint: 'Leave empty to set it from the plan.' });
  const override = field('Negotiated price a year (optional)', 'priceOverride', 'number', { placeholder: 'Use the calculated price' });
  field('Payment terms', 'paymentTerms');
  field('Governing law', 'governingLaw', 'text', { placeholder: 'e.g. New Hampshire', hint: 'The state whose laws apply. Needed before sending.' });
  field('Provider (your legal name)', 'provider', 'text', { hint: 'Your name or your company’s legal name.' });
  field('Private notes', 'notes', 'textarea', { wide: true });
  years.value = String(c.years || 1);

  const quote = el('aside', null, 'adm-quote-box');
  const paint = () => {
    students.closest('label').hidden = plan.value !== 'custom';
    const q = contractQuote({ plan: plan.value, students: Number(students.value), small: Number(small.value), large: Number(large.value), launch: launch.checked, years: Number(years.value) });
    const price = override.value ? Number(override.value) : q.perYear;
    quote.replaceChildren(
      el('p', 'Price', 'adm-sub'),
      el('strong', q.plan === 'pilot' && !price ? 'Free' : `${money(price)} a year`),
      el('p', `${num(q.seats)} students, ${num(q.pool + q.extra)} AI credits a month${q.years === 2 ? `, ${money(price * 2)} over two years` : ''}`, 'fine'),
      ...(override.value ? [el('p', `Calculated price: ${money(q.perYear)}`, 'fine')] : []),
    );
  };
  form.addEventListener('input', paint);
  form.addEventListener('change', paint);
  paint();

  const save = el('button', existing ? 'Save changes' : 'Save draft', 'button gold');
  const err = el('p', null, 'form-error');
  const actions = el('div', null, 'adm-form-actions');
  actions.append(save, err);
  form.append(quote, actions);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const v = Object.fromEntries(new FormData(form));
    const payload = {
      ...v,
      inquiryId: prefill.inquiryId,
      launch: launch.checked,
      years: Number(v.years),
      students: Number(v.students),
      small: Number(v.small || 0),
      large: Number(v.large || 0),
      domains: String(v.domains || '').split(/[\s,]+/).filter(Boolean),
    };
    if (!v.endsOn) delete payload.endsOn;
    save.disabled = true;
    try {
      if (existing) await api(`contracts/${existing.id}`, { method: 'PATCH', body: payload });
      else await api('contracts', { method: 'POST', body: payload });
      closeDialog();
      toast('Contract saved as a draft.');
      location.hash = '#contracts';
      await refresh();
    } catch (e2) {
      save.disabled = false;
      err.textContent = e2.message;
    }
  });
  body.append(form);
}

function sendDialog(c) {
  const link = contractLink(c);
  const body = openDialog(`Send the contract to ${c.school_name}`, ['The school opens this private link, reads the agreement and signs online. You’ll see it here as “Signed, ready to activate”.']);
  const input = el('input', null, 'adm-link');
  input.readOnly = true;
  input.value = link;
  const actions = el('div', null, 'row-actions');
  const copy = el('button', 'Copy link', 'button gold');
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(link);
    toast('Link copied.');
  });
  const mail = el('a', 'Email it', 'button ghost');
  const text = `Hello ${c.contact_name || ''},\n\nHere is the Internium for Schools agreement for ${c.school_name}. You can read it and sign online at this private link:\n\n${link}\n\nOnce it’s signed, we’ll set up your school and send your access code.\n\nBest,\n${me.provider || 'Internium'}`;
  mail.href = `mailto:${c.contact_email || ''}?subject=${encodeURIComponent(`Internium agreement for ${c.school_name}`)}&body=${encodeURIComponent(text)}`;
  actions.append(copy, mail);
  body.append(input, actions);
}

function paperDialog(c) {
  const body = openDialog('Signed on paper', [`Use this if ${c.school_name} signed a printed or PDF copy instead of signing online.`]);
  const form = el('form', null, 'stack');
  form.noValidate = true;
  const mk = (label, name, type = 'text') => {
    const l = el('label', null, 'field');
    const i = el('input');
    i.name = name;
    i.type = type;
    l.append(el('span', label, 'field-label'), i);
    form.append(l);
  };
  mk('Name of the person who signed', 'name');
  mk('Their title', 'title');
  mk('Their email', 'email', 'email');
  const save = el('button', 'Mark as signed', 'button gold');
  const err = el('p', null, 'form-error');
  form.append(save, err);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`contracts/${c.id}/mark-signed`, { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      closeDialog();
      await refresh();
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
  body.append(form);
}

async function activate(c) {
  if (!confirm(`Activate ${c.school_name}? Students with ${(c.domains || []).join(', ')} emails can then join with the access code.`)) return;
  const r = await api(`contracts/${c.id}/activate`, { method: 'POST', body: {} });
  await refresh();
  codeDialog(c.school_name, r.code, c.staff_email);
}

function codeDialog(name, code, staffEmail) {
  const body = openDialog(`${name} is live`, ['Send the access code to the school’s staff admin. Students enter it once, after signing in with their school email.']);
  const box = el('p', code, 'adm-code');
  const actions = el('div', null, 'row-actions');
  const copy = el('button', 'Copy code', 'button gold');
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(code);
    toast('Code copied.');
  });
  const mail = el('a', 'Email the staff admin', 'button ghost');
  const text = `Hello,\n\n${name} is now set up on Internium.\n\nFor your students: sign in at ${location.origin} with your school email, then enter this access code when asked: ${code}\n\nFor you: sign in with ${staffEmail} to open Campus office, where you'll find your dashboard, campus board, local employers, and the list of faculty and staff. You can see or change the access code there too.\n\nBest,\n${me.provider || 'Internium'}`;
  mail.href = `mailto:${staffEmail || ''}?subject=${encodeURIComponent(`Your Internium access code for ${name}`)}&body=${encodeURIComponent(text)}`;
  actions.append(copy, mail);
  body.append(box, actions);
}

// ---- Student pilot -----------------------------------------------------------------
const usd = (n) => `$${Number(n || 0).toFixed(2)}`;
const MISS = { very: 'Very disappointed', somewhat: 'Somewhat disappointed', not: 'Not disappointed' };
const FAIR = { none: 'Wouldn’t pay', to10: 'Up to $10', '11to19': '$11 to $19', '20to25': '$20 to $25', over25: 'More than $25', '': 'Not asked (phone app)' };
const pilotLink = (p) => `${location.origin}/?pilot=${encodeURIComponent(p.code)}`;
const emailLines = () => [`From: Internium <${pilots.email.from}>`, `Subject: ${pilots.email.subject}`, ...pilots.email.paragraphs, `[Button: ${pilots.email.button.label}]`, pilots.email.footer];

/** Headings that start with # are number columns. */
function table(headings, rows) {
  const cls = headings.map((h) => (h.startsWith('#') ? 'num' : ''));
  const line = (tag, cells) => {
    const tr = el('tr');
    cells.forEach((v, i) => tr.append(el(tag, String(v), cls[i])));
    return tr;
  };
  const t = el('table', null, 'adm-table');
  const thead = el('thead');
  thead.append(line('th', headings.map((h) => h.replace('#', ''))));
  const tbody = el('tbody');
  tbody.append(...rows.map((r) => line('td', r)));
  t.append(thead, tbody);
  const wrap = el('div', null, 'adm-table-wrap');
  wrap.append(t);
  return wrap;
}
function block(title, ...nodes) {
  const c = el('article', null, 'adm-card');
  c.append(el('h2', title), ...nodes);
  return c;
}

async function renderPilot(body) {
  body.replaceChildren(el('p', 'Loading…', 'fine'));
  try {
    pilots = await api('pilots');
  } catch (err) {
    body.replaceChildren(el('p', `Couldn’t load the pilot (${err.message}). If you haven’t yet, run 017_scout_limits.sql and 018_pilot.sql in Supabase.`, 'adm-empty'));
    return;
  }
  const again = () => renderPilot(body);
  const nodes = [...pilots.pilots.map((p) => pilotCard(p, again)), newPilot(again), dailyUse(pilots.daily)];
  if (pilots.members.length)
    nodes.push(
      block(
        'Students',
        table(
          ['Student', 'Joined', 'Ends', '#Credits used', '#AI cost', 'Tools used', 'Emailed', 'Feedback'],
          pilots.members.map((m) => [m.email, day(m.joined_at), day(m.ends_at), `${num(m.used)} of ${num(m.allowance)}`, usd(m.usd), m.features.join(', ') || 'None yet', m.emailed_at ? day(m.emailed_at) : 'No', m.feedback_at ? day(m.feedback_at) : 'Not yet']),
        ),
      ),
    );
  const full = pilots.feedback.filter((f) => f.kind === 'full');
  const quick = pilots.feedback.filter((f) => f.kind === 'quick');
  if (full.length) {
    const very = full.filter((f) => f.answers.missing === 'very').length;
    const list = el('div', null, 'adm-list');
    for (const f of full) {
      const facts = el('dl', null, 'adm-facts');
      for (const [k, v] of [['Without Internium', MISS[f.answers.missing]], ['Fair price per month', FAIR[f.answers.price || '']], ['May we contact them?', f.answers.contact ? 'Yes' : 'No']]) {
        const d = el('div');
        d.append(el('dt', k), el('dd', v));
        facts.append(d);
      }
      const one = el('section', null, 'adm-mail');
      one.append(el('strong', `${f.email}, ${day(f.created_at)}`), facts, el('p', `Helped most: ${f.answers.best}`), el('p', `Confusing or didn’t work: ${f.answers.problem}`));
      list.append(one);
    }
    nodes.push(block(`Feedback (${full.length})`, el('p', `${very} of ${full.length} would be very disappointed without Internium.`, 'adm-sub'), list));
  }
  if (quick.length)
    nodes.push(block('Quick answers after a result', table(['Tool', 'Useful?', 'Comment', 'Student'], quick.map((f) => [f.answers.tool === 'scout' ? 'Local Scout' : 'Connect', f.answers.useful ? 'Yes' : 'Not really', f.answers.note || '', f.email]))));
  nodes.push(
    block(
      'What AI really costs, last 30 days',
      pilots.costs.length
        ? table(['Tool', '#Students', '#Uses', '#Average', '#Highest', '#Total'], pilots.costs.map((c) => [c.tool, num(c.students), num(c.uses), usd(c.usd / c.uses), usd(c.highest), usd(c.usd)]))
        : el('p', 'Nothing yet. Every use by a signed-in student is added here.', 'adm-sub'),
      el('p', '“scout” is the Pro Local Scout, priced at 90 credits ($0.90). “scout-free” is the free one.', 'fine'),
    ),
  );
  body.replaceChildren(...nodes);
}

/** One bar a day for the last 30 days: how many times pilot students used an AI tool. */
function dailyUse(daily) {
  if (!Array.isArray(daily)) return block('Daily use by pilot students', el('p', 'Run 019_pilot_open.sql in Supabase to see this.', 'adm-sub'));
  const byDay = new Map(daily.map((d) => [String(d.day).slice(0, 10), d]));
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const key = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    days.push(byDay.get(key) || { day: key, students: 0, uses: 0, usd: 0, tools: {} });
  }
  const total = days.reduce((a, d) => a + Number(d.uses), 0);
  if (!total) return block('Daily use by pilot students', el('p', 'Nothing in the last 30 days yet. Each AI use by a pilot student shows up here the same day.', 'adm-sub'));
  const top = Math.max(...days.map((d) => Number(d.uses)));
  const active = days.filter((d) => d.uses > 0).length;
  const cost = days.reduce((a, d) => a + Number(d.usd), 0);
  const busiest = days.find((d) => Number(d.uses) === top);
  const short = (k) => new Date(`${k}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const toolList = (d) => Object.entries(d.tools || {}).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${num(n)}`).join(', ');
  const say = (d) => (d.uses ? `${short(d.day)}: ${num(d.uses)} uses by ${num(d.students)} student${d.students === 1 ? '' : 's'}, ${usd(d.usd)}. ${toolList(d)}.` : `${short(d.day)}: no use.`);
  const readout = el('p', 'Point at a day to see who used what.', 'adm-sub adm-readout');
  readout.setAttribute('aria-live', 'polite');
  const chart = el('div', null, 'adm-bars');
  chart.setAttribute('role', 'list');
  for (const d of days) {
    const bar = el('button', null, 'adm-bar');
    bar.type = 'button';
    bar.setAttribute('role', 'listitem');
    bar.setAttribute('aria-label', say(d));
    const fill = el('span');
    fill.style.setProperty('height', `${d.uses ? Math.max(3, (Number(d.uses) / top) * 100) : 0}%`);
    bar.append(fill);
    const show = () => (readout.textContent = say(d));
    bar.addEventListener('mouseenter', show);
    bar.addEventListener('focus', show);
    bar.addEventListener('click', show);
    chart.append(bar);
  }
  const axis = el('div', null, 'adm-bars-axis');
  axis.append(el('span', short(days[0].day)), el('span', short(days[15].day)), el('span', 'Today'));
  const scale = el('div', null, 'adm-bars-wrap');
  scale.append(el('span', num(top), 'adm-bars-max'), chart);
  const table_ = el('details', null, 'adm-bars-table');
  table_.append(el('summary', 'Show as a table'), table(['Day', '#Students', '#Uses', '#AI cost', 'Tools'], days.filter((d) => d.uses).reverse().map((d) => [day(d.day), num(d.students), num(d.uses), usd(d.usd), toolList(d)])));
  return block(
    'Daily use by pilot students',
    el('p', `Last 30 days: ${num(total)} AI uses on ${active} of 30 days, costing ${usd(cost)}. Busiest: ${short(busiest.day)}, with ${num(top)}.`, 'adm-sub'),
    scale,
    axis,
    readout,
    table_,
  );
}

function pilotCard(p, again) {
  const joined = pilots.members.filter((m) => m.pilot_id === p.id).length;
  const card = el('article', null, 'adm-card');
  const top = el('div', null, 'adm-card-top');
  const title = el('div');
  title.append(el('h3', p.name), el('p', `${joined} of ${p.seats} students joined. ${num(p.credits)} credits each, ${num(p.bonus)} more for feedback, ${p.days} days from joining.`, 'adm-sub'));
  const chips = el('div', null, 'row-actions');
  chips.append(el('span', p.joining ? 'Open' : 'Closed to new students', `adm-chip ${p.joining ? 'active' : ''}`));
  if (p.open) chips.append(el('span', 'On the site', 'adm-chip signed'));
  top.append(title, chips);
  const link = Object.assign(el('input', null, 'adm-link'), { readOnly: true, value: pilotLink(p) });
  link.setAttribute('aria-label', 'Invite link');
  const actions = el('div', null, 'row-actions');
  const act = (label, cls, fn) => {
    const b = el('button', label, `button small ${cls}`);
    b.type = 'button';
    b.addEventListener('click', () => fn().catch((e) => toast(e.message)));
    actions.append(b);
  };
  const patch = async (change) => {
    await api(`pilots/${p.id}`, { method: 'PATCH', body: change });
    toast('Saved.');
    await again();
  };
  act('Copy invite link', '', async () => {
    await navigator.clipboard.writeText(pilotLink(p));
    toast('Link copied.');
  });
  act(p.joining ? 'Stop new students' : 'Let students join again', 'ghost', () => patch({ joining: !p.joining }));
  act(p.open ? 'Take it off the site' : 'Offer it on the site', 'ghost', async () => {
    if (p.open || confirm('Offer this pilot to everyone who visits Internium? They see a pop-up and a Pilot card on the Plans page, with the number of places left, until it’s full. Only one pilot can be on the site.')) await patch({ open: !p.open });
  });
  act(p.emails ? 'Turn off the feedback email' : 'Turn on the feedback email', 'ghost', async () => {
    if (p.emails || confirm(`Send this email once to each student, after they’ve used more than three AI tools or half their credits?\n\n${emailLines().join('\n\n')}`)) await patch({ emails: !p.emails });
  });
  const mail = !p.emails ? 'off' : pilots.email.on ? 'on' : 'on, but nothing is sent until BREVO_API_KEY is set in Render';
  const site = p.open ? (p.joining && joined < p.seats ? `On the site: visitors see “${p.seats - joined} spots left”. ` : 'On the site, but hidden because it’s full or closed. ') : '';
  card.append(top, link, el('p', `${site}Feedback email: ${mail}. If every student uses every credit, AI should cost about ${usd((p.seats * (p.credits + p.bonus)) / 100)}.`, 'fine'), actions);
  return card;
}

function newPilot(again) {
  const form = el('form', null, 'adm-form');
  const fields = {};
  for (const [k, label, value, min, max] of [
    ['name', 'Name (only you see it)', `Pilot ${new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`],
    ['seats', 'Students', 30, 1, 1000],
    ['credits', 'Credits for each student', 500, 0, 5000],
    ['bonus', 'More credits for feedback', 500, 0, 5000],
    ['days', 'Days from joining', 28, 1, 365],
  ]) {
    const l = el('label', null, 'field');
    fields[k] = Object.assign(el('input'), min === undefined ? { maxLength: 80 } : { type: 'number', min, max }, { value, required: true });
    l.append(el('span', label, 'field-label'), fields[k]);
    form.append(l);
  }
  const site = el('label', null, 'field wide');
  const onSite = Object.assign(el('input'), { type: 'checkbox', checked: true });
  site.append(el('span', 'Offer it on the site: a pop-up for visitors and a Pilot card on the Plans page, until it’s full', 'field-label'), onSite);
  form.append(site);
  const mail = el('label', null, 'field wide');
  const on = Object.assign(el('input'), { type: 'checkbox' });
  mail.append(el('span', 'Send this email once to each student, after they’ve used more than three AI tools or half their credits', 'field-label'), on);
  const text = el('section', null, 'adm-mail field wide');
  text.append(...emailLines().map((line) => el('p', line)));
  const cost = el('p', '', 'fine');
  const paint = () => (cost.textContent = `If every student uses every credit, AI should cost about ${usd((Number(fields.seats.value) * (Number(fields.credits.value) + Number(fields.bonus.value))) / 100)}.`);
  form.addEventListener('input', paint);
  paint();
  const actions = el('div', null, 'adm-form-actions');
  const go = el('button', 'Make the pilot', 'button');
  actions.append(go, cost);
  form.append(mail, text, actions);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    go.disabled = true;
    try {
      await api('pilots', { method: 'POST', body: { ...Object.fromEntries(Object.entries(fields).map(([k, i]) => [k, i.value])), emails: on.checked, open: onSite.checked } });
      toast('Pilot made. Copy its invite link and send it to your students.');
      await again();
    } catch (err) {
      toast(err.message);
      go.disabled = false;
    }
  });
  const box = el('details', null, 'adm-card');
  box.open = !pilots.pilots.length;
  box.append(el('summary', 'New pilot'), form);
  return box;
}

// ---- Schools -----------------------------------------------------------------------
function renderSchools(body) {
  if (!data.schools.length) {
    body.append(el('p', 'No schools yet. Activate a signed contract to add one.', 'adm-empty'));
    return;
  }
  const cards = el('div', null, 'adm-list');
  for (const s of data.schools) {
    const card = el('article', null, 'adm-card');
    const top = el('div', null, 'adm-card-top');
    const title = el('div');
    title.append(el('h3', s.name), el('p', `${PLAN[s.plan]} plan, ${day(s.startsOn)} to ${day(s.endsOn)}`, 'adm-sub'));
    top.append(title, el('span', s.active ? 'Active' : 'Ended', `adm-chip ${s.active ? 'active' : 'cancelled'}`));
    const meters = el('div', null, 'adm-meters');
    const meter = (label, used, total) => {
      const m = el('div', null, 'adm-meter');
      const pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0;
      const bar = el('div', null, 'campus-meter');
      const fill = el('span');
      fill.style.width = `${pct}%`;
      bar.append(fill);
      m.append(el('span', `${label}: ${num(used)} of ${num(total)} (${pct}%)`), bar);
      meters.append(m);
    };
    meter('Students joined', s.students, s.seats);
    meter('AI credits used this month', s.used, s.pool + s.extra);
    const facts = el('dl', null, 'adm-facts');
    for (const [k, v] of [
      ['Access code', s.code],
      ['Domains', (s.domains || []).join(', ')],
      ['Staff', (s.staffEmails || []).join(', ') || 'None yet'],
      ['Faculty', String(s.faculty)],
      ['Extra credits', s.extra ? `${num(s.extra)} a month` : 'None'],
    ]) {
      const d = el('div');
      d.append(el('dt', k), el('dd', v, k === 'Access code' ? 'adm-code-inline' : ''));
      facts.append(d);
    }
    const actions = el('div', null, 'row-actions');
    const act = (label, cls, fn) => {
      const b = el('button', label, `button small ${cls}`);
      b.type = 'button';
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await fn();
        } catch (err) {
          toast(err.message);
        } finally {
          b.disabled = false;
        }
      });
      actions.append(b);
    };
    const patch = async (body2, msg) => {
      await api(`schools/${s.id}`, { method: 'PATCH', body: body2 });
      toast(msg);
      await refresh();
    };
    act('Add 10,000 credits a month', 'gold', () => (confirm(`Add a 10,000-credit bundle to ${s.name}? Bill them $2,000 a year.`) ? patch({ addCredits: 10000 }, 'Bundle added.') : null));
    act('Add 50,000 credits a month', 'ghost', () => (confirm(`Add a 50,000-credit bundle to ${s.name}? Bill them $9,500 a year.`) ? patch({ addCredits: 50000 }, 'Bundle added.') : null));
    if (s.extra) act('Remove 10,000', 'ghost', () => patch({ addCredits: -10000 }, 'Removed.'));
    act('Copy code', 'ghost', async () => {
      await navigator.clipboard.writeText(s.code);
      toast('Code copied.');
    });
    act('Change code', 'ghost', () => (confirm('Make a new access code? The old one stops working for new students; students who already joined stay.') ? patch({ rotateCode: true }, 'New code made.') : null));
    act('Edit', 'ghost', async () => schoolEditor(s));
    card.append(top, meters, facts, actions);
    cards.append(card);
  }
  body.append(cards);
}

function schoolEditor(s) {
  const body = openDialog(`Edit ${s.name}`);
  const form = el('form', null, 'adm-form');
  form.noValidate = true;
  const field = (label, name, type, value, hint) => {
    const l = el('label', null, 'field');
    const i = el('input');
    i.name = name;
    i.type = type;
    i.value = value ?? '';
    l.append(el('span', label, 'field-label'), i);
    if (hint) l.append(el('span', hint, 'fine'));
    form.append(l);
  };
  field('Ends', 'endsOn', 'date', String(s.endsOn).slice(0, 10), 'Extend this when the school renews.');
  field('Students covered', 'seats', 'number', s.seats);
  field('Monthly AI pool (before bundles)', 'pool', 'number', s.pool);
  field('Student email domains', 'domains', 'text', (s.domains || []).join(', '));
  field('Add a staff admin by email', 'staffEmail', 'email', '', 'Optional. They get Campus office access next time they sign in.');
  const save = el('button', 'Save', 'button gold');
  const err = el('p', null, 'form-error');
  const actions = el('div', null, 'adm-form-actions');
  actions.append(save, err);
  form.append(actions);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form));
    try {
      await api(`schools/${s.id}`, {
        method: 'PATCH',
        body: { endsOn: v.endsOn, seats: Number(v.seats), pool: Number(v.pool), domains: v.domains.split(/[\s,]+/).filter(Boolean), staffEmail: v.staffEmail || undefined },
      });
      closeDialog();
      toast('Saved.');
      await refresh();
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
  body.append(form);
}

// Module scripts run after the deferred Supabase script, so the page is ready here.
start();
mountBrandMarks();
