// The owner's admin page: students (who signed up, what they did, checkout tries), feedback,
// what AI really costs, school requests, contracts and active schools.
// Everything goes through /api/admin, which checks that you're the owner.
import { mountBrandMarks } from './brand.js';
import { $, el, toast, openDialog, closeDialog, closeOnBackdrop } from './ui.js';
import { contractQuote, money } from './school-pricing.js';

const root = $('adm');
let token = '';
let data = { inquiries: [], contracts: [], schools: [] };
let me = {};
let tab = (location.hash || '#people').slice(1);
let showAll = false;

const STATUS = { new: 'New', talking: 'Talking', contract: 'Contract drafted', won: 'Won', closed: 'Closed' };
const CSTATUS = { draft: 'Draft', sent: 'Waiting for signature', signed: 'Signed, ready to activate', active: 'Active', cancelled: 'Cancelled' };
const PLAN = { pilot: 'Pilot', department: 'Department', campus: 'Campus', custom: 'Custom' };
const TITLES = { visits: 'Visitors', people: 'Students', activity: 'What students did', checkout: 'Subscriptions and checkout', feedback: 'Feedback', costs: 'What AI really costs' };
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
    try {
      localStorage.setItem('fieldwork-not-counted', '1'); // the owner's own browsing isn't counted as a visit (visit.js)
    } catch {
      /* storage blocked */
    }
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
  tab = location.hash.slice(1) || 'people';
  render();
});

function render() {
  const head = el('header', null, 'adm-head');
  const school = ['requests', 'contracts', 'schools'].includes(tab);
  head.append(el('h1', TITLES[tab] || 'Schools admin'));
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
  for (const [k, label] of [['people', 'Students'], ['visits', 'Visitors'], ['activity', 'Activity'], ['checkout', 'Subscriptions'], ['feedback', 'Feedback'], ['costs', 'AI costs'], ['requests', 'School requests'], ['contracts', 'Contracts'], ['schools', 'Schools']]) {
    const a = el('a', label);
    a.href = `#${k}`;
    if (k === tab) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  const body = el('div', null, 'adm-body');
  ({ people: renderPeople, visits: renderVisits, activity: renderActivity, checkout: renderCheckout, feedback: renderFeedback, requests: renderRequests, contracts: renderContracts, schools: renderSchools, costs: renderCosts }[tab] || renderPeople)(body);
  root.replaceChildren(head, ...(school ? [stats] : []), nav, body);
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

// ---- AI costs ----------------------------------------------------------------------
const usd = (n) => `$${Number(n || 0).toFixed(2)}`;
const MISS = { very: 'Very disappointed', somewhat: 'Somewhat disappointed', not: 'Not disappointed' };
const FAIR = { none: 'Wouldn’t pay', to10: 'Up to $10', '11to19': '$11 to $19', '20to25': '$20 to $25', over25: 'More than $25', '': 'Not asked (phone app)' };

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

/** What each AI tool really cost in the last 30 days, and students still on credits from the old pilot. */
// Local Scout, old search against new, on one real request. Runs on the live site with real AI,
// so each comparison costs about $2. The tally below is for this visit only.
const compared = [];
function scoutCompare() {
  const form = el('form', null, 'adm-compare');
  const input = (name, placeholder, size) => {
    const i = el('input');
    Object.assign(i, { name, placeholder, required: true, size });
    i.setAttribute('aria-label', placeholder);
    return i;
  };
  const go = el('button', 'Compare (about $2)', 'button small');
  go.type = 'submit';
  form.append(input('field', 'Field, like marketing', 22), input('city', 'City', 14), input('state', 'State, like MA', 10), go);
  const out = el('div');
  const paint = () => {
    const nodes = [];
    const done = compared.filter((c) => c.classic.ok && c.split.ok);
    if (done.length) {
      const avg = (pick) => done.reduce((s, c) => s + pick(c), 0) / done.length;
      const one = (n) => (Math.round(n * 10) / 10).toString();
      nodes.push(
        table(['So far', '#Old search', '#New search'], [
          ['Average cost', usd(avg((c) => c.classic.usd)), usd(avg((c) => c.split.usd))],
          ['Average open postings found', one(avg((c) => c.classic.open)), one(avg((c) => c.split.open))],
          ['Of those, page says "open"', one(avg((c) => c.classic.confirmed)), one(avg((c) => c.split.confirmed))],
          ['Average seconds', one(avg((c) => c.classic.seconds)), one(avg((c) => c.split.seconds))],
        ]),
        el('p', `${done.length} ${done.length === 1 ? 'comparison' : 'comparisons'} this visit. Aim for 10 across different fields and cities before deciding.`, 'fine'),
      );
    }
    for (const c of compared) {
      const side = (r, name) => {
        const d = el('details');
        d.append(el('summary', r.ok ? `${name}: ${r.open} open postings, ${usd(r.usd)}, ${r.seconds} s` : `${name}: failed (${r.error})`));
        const ul = el('ul');
        for (const p of r.postings) {
          const li = el('li');
          const a = el('a', `${p.title || 'Posting'} · ${p.employer || ''}`);
          a.href = p.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          li.append(a, el('span', p.fit === null ? '' : `  fit ${p.fit}`, 'fine'));
          ul.append(li);
        }
        d.append(ul);
        return d;
      };
      nodes.push(el('h3', `${c.wishes.field} in ${c.wishes.city}, ${c.wishes.state}`), side(c.classic, 'Old'), side(c.split, 'New'), el('p', `${c.both} postings were found by both.`, 'fine'));
    }
    out.replaceChildren(...nodes);
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    go.disabled = true;
    go.textContent = 'Searching both ways… (1–3 minutes)';
    try {
      compared.unshift(await api('scout-compare', { method: 'POST', body }));
      paint();
    } catch (err) {
      out.prepend(el('p', `That comparison didn’t finish: ${err.message}`, 'adm-empty'));
    }
    go.disabled = false;
    go.textContent = 'Compare (about $2)';
  });
  paint();
  return block(
    'Local Scout: old search against new',
    el('p', 'Runs the same request through the old search (one long Opus search) and the new one (four short Sonnet searches), with the same page checks and ranking after. Open the postings and judge them yourself: are they real, open and a good fit?', 'adm-sub'),
    form,
    out,
  );
}

async function renderCosts(body) {
  body.replaceChildren(el('p', 'Loading…', 'fine'));
  let r;
  try {
    r = await api('costs');
  } catch (err) {
    body.replaceChildren(el('p', `Couldn’t load the costs (${err.message}). If you haven’t yet, run 017_scout_limits.sql in Supabase.`, 'adm-empty'));
    return;
  }
  const costs = Array.isArray(r.costs) ? r.costs : [];
  const total = costs.reduce((s, c) => s + Number(c.usd || 0), 0);
  const nodes = [
    block(
      'What AI really costs, last 30 days',
      costs.length
        ? table(['Tool', '#Students', '#Uses', '#Average', '#Highest', '#Total'], costs.map((c) => [c.tool, num(c.students), num(c.uses), usd(c.usd / c.uses), usd(c.highest), usd(c.usd)]))
        : el('p', 'Nothing yet. Every use by a signed-in student is added here.', 'adm-sub'),
      el('p', `${usd(total)} in all. “scout” is the Pro Local Scout, priced at 36 credits since 13 Dec 2026 (it was 90). “scout-free” is the free one. “voice” is understanding a spoken search; the spoken lines themselves are billed by ElevenLabs.`, 'fine'),
    ),
  ];
  nodes.push(scoutCompare());
  if (r.members?.length)
    nodes.push(
      block(
        'Students still on pilot credits',
        el('p', 'The pilot is closed to new students. These students joined before, and keep their credits until the date shown.', 'adm-sub'),
        table(['Student', 'Joined', 'Ends', '#Credits used', '#AI cost'], r.members.map((m) => [m.email, day(m.joined_at), day(m.ends_at), `${num(m.used)} of ${num(m.allowance)}`, usd(m.usd)])),
      ),
    );
  body.replaceChildren(...nodes);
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

// ---- Students: who signed up, what they did, who tried to subscribe (supabase/020) ----------
let dash = null; // { people, activity, checkouts }, loaded when one of these tabs opens
const RUN_020 = 'Run supabase/020_admin_dashboard.sql in Supabase (SQL Editor → New query → paste → Run), then reload.';
const shortDay = (k) => new Date(`${String(k).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const ago = (iso) => {
  if (!iso) return 'Never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return mins <= 1 ? 'Just now' : `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 31 ? `${days} day${days === 1 ? '' : 's'} ago` : day(iso);
};
const TOOL = { scout: 'Local Scout (Pro)', 'scout-free': 'Local Scout (free)', connect: 'Connect', 'voice-search': 'Voice search', 'spoken-coach': 'Voice coach', 'spoken-line': 'Read aloud', resume: 'Résumé review', interview: 'Interview practice', outreach: 'Outreach email', coach: 'Coach' };
const toolName = (t) => TOOL[t] || String(t).replace(/-/g, ' ');
const WORK = { resume: 'résumé', outreach: 'outreach emails', employers: 'employer list', activity: 'activity log', assist: 'application answers', 'app-checks': 'application checks', coach: 'coach chat', scout: 'Local Scout results', connections: 'Connect people', 'connect-last': 'Connect results' };
const ACTIVE = new Set(['active', 'trialing', 'past_due']);
const paying = (p) => !!p.subscription && ACTIVE.has(p.subscription.status);
const planOf = (p) => (paying(p) ? `Pro (${p.subscription.plan || 'monthly'})` : p.pilot ? 'Pilot' : p.school ? 'School' : 'Free');
const triesFor = (id) => (Array.isArray(dash?.checkouts) ? dash.checkouts.filter((c) => c.user_id === id) : []);
const checkoutWord = (rows) => (!rows.length ? '—' : rows.some((c) => c.paid) ? 'Paid' : rows.some((c) => c.status === 'open') ? 'On checkout now' : `Left checkout${rows.length > 1 ? ` ×${rows.length}` : ''}`);

async function loadDash(body, force = false) {
  if (dash && !force) return true;
  body.replaceChildren(el('p', 'Loading…', 'fine'));
  try {
    dash = await api('people');
    return true;
  } catch (err) {
    body.replaceChildren(el('p', `Couldn’t load students (${err.message}). ${RUN_020}`, 'adm-empty'));
    return false;
  }
}

function refreshButton(body, again) {
  const b = el('button', 'Refresh', 'button ghost small');
  b.type = 'button';
  b.addEventListener('click', async () => {
    if (await loadDash(body, true)) again(body);
  });
  return b;
}

function statRow(items) {
  const stats = el('div', null, 'adm-stats');
  for (const [label, value, note] of items) {
    const d = el('div', null, 'adm-stat');
    d.append(el('span', label), el('strong', String(value)), el('small', note));
    stats.append(d);
  }
  return stats;
}

/** One bar a day. value(d) is the bar's height, say(d) the sentence for that day. */
function barChart(title, days, value, say, note) {
  const total = days.reduce((a, d) => a + value(d), 0);
  if (!total) return block(title, el('p', note || 'Nothing in the last 30 days yet.', 'adm-sub'));
  const top = Math.max(...days.map(value));
  const readout = el('p', 'Point at a day for its number.', 'adm-sub adm-readout');
  readout.setAttribute('aria-live', 'polite');
  const chart = el('div', null, 'adm-bars');
  chart.setAttribute('role', 'list');
  for (const d of days) {
    const bar = el('button', null, 'adm-bar');
    bar.type = 'button';
    bar.setAttribute('role', 'listitem');
    bar.setAttribute('aria-label', say(d));
    const fill = el('span');
    fill.style.setProperty('height', `${value(d) ? Math.max(3, (value(d) / top) * 100) : 0}%`);
    bar.append(fill);
    const show = () => (readout.textContent = say(d));
    bar.addEventListener('mouseenter', show);
    bar.addEventListener('focus', show);
    bar.addEventListener('click', show);
    chart.append(bar);
  }
  const axis = el('div', null, 'adm-bars-axis');
  axis.append(el('span', shortDay(days[0].day)), el('span', shortDay(days[Math.floor(days.length / 2)].day)), el('span', 'Today'));
  const scale = el('div', null, 'adm-bars-wrap');
  scale.append(el('span', num(top), 'adm-bars-max'), chart);
  return block(title, el('p', `Last ${days.length} days: ${num(total)} in all.`, 'adm-sub'), scale, axis, readout);
}

function renderPeople(body) {
  loadDash(body).then((ok) => ok && paintPeople(body));
}

function paintPeople(body) {
  const people = Array.isArray(dash.people) ? dash.people : [];
  const daily = Array.isArray(dash.activity?.daily) ? dash.activity.daily : [];
  const tries = Array.isArray(dash.checkouts) ? dash.checkouts : [];
  const weekAgo = Date.now() - 7 * 86400000;
  const today = daily[daily.length - 1] || { active: 0 };
  const seen7 = people.filter((p) => p.last_active && new Date(p.last_active).getTime() > weekAgo).length;
  const triedIds = new Set(tries.map((c) => c.user_id).filter(Boolean));
  const stats = statRow([
    ['Accounts', num(people.length), `${num(people.filter((p) => new Date(p.created_at).getTime() > weekAgo).length)} new this week`],
    ['Opened Internium today', num(today.active), `${num(seen7)} in the last 7 days`],
    ['Used an AI tool', num(people.filter((p) => Number(p.ai_uses) > 0).length), `${num(people.reduce((a, p) => a + Number(p.ai_uses || 0), 0))} uses in all`],
    ['AI cost so far', usd(people.reduce((a, p) => a + Number(p.ai_usd || 0), 0)), 'Claude, for every account'],
    ['Paying for Pro', num(people.filter(paying).length), `${num(triedIds.size)} opened checkout`],
  ]);

  const charts = el('div', null, 'adm-grid-2');
  charts.append(
    barChart('New accounts per day', daily, (d) => Number(d.signups), (d) => `${shortDay(d.day)}: ${num(d.signups)} new account${Number(d.signups) === 1 ? '' : 's'}.`),
    barChart('Students who opened Internium per day', daily, (d) => Number(d.active), (d) => `${shortDay(d.day)}: ${num(d.active)} signed-in student${Number(d.active) === 1 ? '' : 's'}.`, 'Counting starts once 020 is run and the site is deployed: each signed-in student who opens Internium counts once a day.'),
  );

  // Search and filters
  const tools = el('div', null, 'adm-tools');
  const search = Object.assign(el('input'), { type: 'search', placeholder: 'Search email, name, major or city' });
  search.setAttribute('aria-label', 'Search students');
  const filter = el('select');
  filter.setAttribute('aria-label', 'Show');
  for (const [v, l] of [['all', 'Everyone'], ['active7', 'Opened in the last 7 days'], ['ai', 'Used an AI tool'], ['paying', 'Paying for Pro'], ['tried', 'Opened checkout, didn’t pay'], ['idle', 'Signed up, nothing else yet']]) filter.append(Object.assign(el('option', l), { value: v }));
  tools.append(search, filter, refreshButton(body, paintPeople));

  const list = el('div');
  const paint = () => {
    const q = search.value.trim().toLowerCase();
    const f = filter.value;
    const rows = people.filter((p) => {
      if (q && ![p.email, p.name, p.major, p.city, p.state].some((v) => String(v || '').toLowerCase().includes(q))) return false;
      if (f === 'active7') return p.last_active && new Date(p.last_active).getTime() > weekAgo;
      if (f === 'ai') return Number(p.ai_uses) > 0;
      if (f === 'paying') return paying(p);
      if (f === 'tried') return triedIds.has(p.id) && !paying(p);
      if (f === 'idle') return !Number(p.ai_uses) && !Number(p.saved) && !Number(p.applications) && !(p.work || []).length && !p.roadmap;
      return true;
    });
    if (!rows.length) return list.replaceChildren(el('p', 'No students match.', 'adm-empty'));
    const t = el('table', null, 'adm-table adm-people');
    const head = el('tr');
    for (const [h, n] of [['Student'], ['Joined'], ['Last seen'], ['Days', 1], ['Saved', 1], ['Tracking', 1], ['AI uses', 1], ['Plan'], ['Checkout']]) head.append(el('th', h, n ? 'num' : ''));
    const thead = el('thead');
    thead.append(head);
    const tbody = el('tbody');
    for (const p of rows) {
      const tr = el('tr', null, 'adm-click');
      tr.tabIndex = 0;
      const who = el('td');
      who.append(el('strong', p.email || '(no email)'), el('small', [p.name, p.major, [p.city, p.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || (p.confirmed ? 'No profile yet' : 'Email not confirmed yet'), 'adm-sub'));
      const lastSeen = p.last_active && (!p.last_sign_in_at || p.last_active > p.last_sign_in_at) ? p.last_active : p.last_sign_in_at;
      tr.append(
        who,
        el('td', day(p.created_at)),
        el('td', ago(lastSeen)),
        el('td', num(p.days), 'num'),
        el('td', num(p.saved), 'num'),
        el('td', Number(p.applied) ? `${num(p.applications)} (${num(p.applied)} applied)` : num(p.applications), 'num'),
        el('td', num(p.ai_uses), 'num'),
        el('td', planOf(p)),
        el('td', checkoutWord(triesFor(p.id))),
      );
      const open = () => personDialog(p);
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open()));
      tbody.append(tr);
    }
    t.append(thead, tbody);
    const wrap = el('div', null, 'adm-table-wrap');
    wrap.append(t);
    list.replaceChildren(el('p', `${num(rows.length)} of ${num(people.length)} students. Click a student to see everything they did.`, 'adm-sub'), wrap);
  };
  search.addEventListener('input', paint);
  filter.addEventListener('change', paint);
  paint();
  body.replaceChildren(stats, charts, block('Everyone with an account', tools, list));
}

// One line per thing a student did.
function sentence(e) {
  const d = e.detail || '';
  switch (e.kind) {
    case 'signup': return `Made an account (${d === 'google' ? 'Google' : 'email'})`;
    case 'visit': return 'Opened Internium';
    case 'saved': return `Saved “${d}”`;
    case 'application': return `Started tracking “${d}”`;
    case 'application_update': return `Updated “${d}”`;
    case 'work': return `Saved their ${WORK[d] || d}`;
    case 'roadmap': return 'Updated their roadmap';
    case 'ai': {
      const [tool, n] = d.split(' ×');
      return `Used ${toolName(tool)}${Number(n) > 1 ? ` ${n} times` : ''} that day`;
    }
    case 'pilot': return `Joined the pilot “${d}”`;
    case 'feedback': return `Sent feedback (${d})`;
    case 'subscription': return `Pro subscription: ${d}`;
    default: return `${e.kind} ${d}`;
  }
}

function timeline(events, { showEmail = true } = {}) {
  if (!events.length) return el('p', 'Nothing yet.', 'adm-sub');
  const box = el('div', null, 'adm-timeline');
  let lastDay = '';
  for (const e of events) {
    const k = String(e.at).slice(0, 10);
    if (k !== lastDay) {
      box.append(el('h3', day(e.at)));
      lastDay = k;
    }
    const row = el('p', null, `adm-event kind-${e.kind}`);
    row.append(el('time', e.whole_day ? 'that day' : new Date(e.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })));
    if (showEmail) row.append(el('strong', e.email || ''));
    row.append(el('span', sentence(e)));
    box.append(row);
  }
  return box;
}

async function personDialog(p) {
  const body = openDialog(p.email || 'Student', [[p.name, p.major, p.level, [p.city, p.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'No profile filled in yet.']);
  const facts = el('dl', null, 'adm-facts');
  const tools = Object.entries(p.tools || {}).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${toolName(t)} ${num(n)}`).join(', ');
  const tries = triesFor(p.id);
  for (const [k, v] of [
    ['Joined', `${day(p.created_at)} with ${p.provider === 'google' ? 'Google' : 'email'}${p.confirmed ? '' : ' (email not confirmed)'}`],
    ['Last signed in', when(p.last_sign_in_at)],
    ['Days they opened Internium', num(p.days)],
    ['Plan', planOf(p) + (p.subscription?.cancelling ? ', cancelling' : '') + (p.school ? ` · ${p.school}` : '')],
    ['Saved', num(p.saved)],
    ['Tracking', `${num(p.applications)} (${num(p.applied)} applied or further)`],
    ['Work saved', (p.work || []).map((w) => WORK[w] || w).join(', ') + (p.resume ? (p.work?.length ? ', résumé file' : 'résumé file') : '') + (p.roadmap ? ', roadmap' : '') || 'None'],
    ['AI tools', tools ? `${tools} (cost us ${usd(p.ai_usd)})` : 'None yet'],
    ['Checkout', tries.length ? tries.map((c) => `${when(c.at)}: ${c.plan || 'Pro'}, ${c.paid ? 'paid' : c.status === 'open' ? 'on the page' : 'left without paying'}`).join(' · ') : 'Never opened it'],
    ['Feedback sent', num(p.feedback)],
  ]) {
    const d = el('div');
    d.append(el('dt', k), el('dd', v));
    facts.append(d);
  }
  const story = el('div', null, 'adm-person-story');
  story.append(el('p', 'Loading what they did…', 'fine'));
  body.append(facts, el('h3', 'Everything they did'), story);
  try {
    const a = await api(`people/${p.id}`);
    story.replaceChildren(timeline(a.events || [], { showEmail: false }));
  } catch (err) {
    story.replaceChildren(el('p', err.message, 'adm-empty'));
  }
}

// ---- Visitors: everyone who opened the website, signed in or not (023) ----------
async function renderVisits(body) {
  body.replaceChildren(el('p', 'Loading…', 'fine'));
  let v;
  try {
    v = await api('visits');
  } catch (err) {
    body.replaceChildren(el('p', `Couldn’t load visitors (${err.message}). Run supabase/023_site_visits.sql in Supabase (SQL Editor → New query → paste → Run), then reload.`, 'adm-empty'));
    return;
  }
  const daily = Array.isArray(v.daily) ? v.daily : [];
  const sum = (rows, key) => rows.reduce((a, d) => a + Number(d[key] || 0), 0);
  const today = daily[daily.length - 1] || {};
  const week = daily.slice(-7);
  const before = daily.slice(-14, -7);
  const top = (rows, key) => (rows?.length ? rows[0][key] : '—');
  const share = (rows, key, label) => table([label, '#Visitors'], rows.map((r) => [r[key], num(r.visitors)]));
  const pageName = (p) => (p === '/' ? 'Home' : p);
  const refresh = el('button', 'Refresh', 'button ghost small');
  refresh.type = 'button';
  refresh.addEventListener('click', () => renderVisits(body));
  const tools = el('div', null, 'adm-tools');
  tools.append(refresh);
  const nodes = [
    statRow([
      ['Visitors today', num(today.visitors), `${num(today.pages)} pages opened${today.tools != null ? `, ${num(today.tools)} tool uses` : ''}`],
      ['Last 7 days', num(sum(week, 'visitors')), `${num(sum(before, 'visitors'))} the 7 days before`],
      ['Last 30 days', num(sum(daily, 'visitors')), `${num(sum(daily, 'pages'))} pages opened`],
      ['Top source', top(v.sources, 'source'), 'where most visits came from'],
      ['Top landing page', pageName(top(v.landing, 'path')), 'where most visits started'],
    ]),
    barChart('Visitors per day', daily, (d) => Number(d.visitors || 0), (d) => `${shortDay(d.day)}: ${num(d.visitors)} ${Number(d.visitors) === 1 ? 'visitor' : 'visitors'}, ${num(d.pages)} pages opened`, 'No visits counted yet. They appear here as soon as someone opens the site.'),
  ];
  if (v.journeys) {
    const guests = (v.journeys || []).filter((j) => !j.signedIn).length;
    nodes.push(
      block(
        'Tools visitors used',
        el('p', 'Every visitor, signed in or not, for the last 30 days. “Needed sign-in” or “needed Pro” means they tried the tool and were asked to sign in or go Pro.', 'adm-sub'),
        v.tools?.length
          ? table(
              ['Tool', '#Uses', '#Visitors', '#Not signed in', '#Worked', '#Needed sign-in', '#Needed Pro', '#Hit a limit', '#Failed'],
              v.tools.map((t) => [t.tool, num(t.uses), num(t.visitors), num(t.guests), num(t.ok), num(t.signin), num(t.pro), num(t.limit), num(t.failed)]),
            )
          : el('p', 'No tool used yet. Uses appear here as soon as a visitor runs one.', 'adm-sub'),
      ),
    );
    if (v.stops?.length) nodes.push(block('Where visits ended', el('p', 'The last thing each visit did before the visitor left.', 'adm-sub'), table(['Last thing they did', '#Visits'], v.stops.map((s) => [stepText(s), num(s.visitors)]))));
    nodes.push(block('Each visit, step by step', el('p', `The latest ${num(v.journeys.length)} visits (${num(guests)} never signed in), newest first. Open one to see every page and tool in order. Visitors are anonymous: the same browser is one visitor for a day (UTC), and visits on different days can’t be linked.`, 'adm-sub'), journeys(v.journeys)));
  } else nodes.push(block('Tools visitors used', el('p', 'Run supabase/024_visit_steps.sql in Supabase (SQL Editor → New query → paste → Run) to see which tools visitors used and where they stopped.', 'adm-empty')));
  if (v.sources?.length) nodes.push(block('Where visitors came from', el('p', '“Direct” means the address was typed, bookmarked, or opened from an app that doesn’t say where the link was. A link with ?utm_source=name on the end is counted under that name.', 'adm-sub'), share(v.sources, 'source', 'Source')));
  if (v.landing?.length) nodes.push(block('Where visits started', share(v.landing.map((r) => ({ ...r, path: pageName(r.path) })), 'path', 'First page')));
  if (v.devices?.length) nodes.push(block('Devices', share(v.devices, 'device', 'Device')));
  if (v.countries?.length) nodes.push(block('Countries', share(v.countries, 'country', 'Country')));
  if (v.recent?.length) nodes.push(block('Latest visits', table(['When', 'First page', 'Source', 'Device', '#Pages'], v.recent.map((r) => [when(r.at), pageName(r.path), r.source, r.device + (r.country ? `, ${r.country}` : ''), num(r.pages)]))));
  nodes.push(
    el(
      'p',
      'Counted when a page opens in a real browser, so search-engine crawlers and scanners aren’t in these numbers. One browser counts once a day (days are UTC). Pages opened inside the app and tools used count too, but never what was typed (no search words, no résumé, no names). No cookie and no IP address is kept. Not counted: the phone app, browsers that ask not to be tracked, and any browser that has opened this admin page.',
      'adm-sub',
    ),
  );
  body.replaceChildren(tools, ...nodes);
}

// Pages inside the app by name: "/#ai/resume" -> "AI Studio › Résumé", "/" -> "Home".
const VIEW_NAMES = { home: 'Home', discover: 'Discover', saved: 'Saved', applications: 'Applications', roadmap: 'Roadmap', ai: 'AI Studio', campus: 'Campus', plans: 'Plans', profile: 'Profile' };
const STUDIO_NAMES = { resume: 'Résumé', coach: 'Coach', essay: 'Essay', interview: 'Interview practice', letter: 'Letters', local: 'Local Scout', application: 'Application drafts', billing: 'Billing' };
function pageLabel(p = '') {
  const [path, hash = ''] = String(p).split('#');
  if (!hash) return path === '/' ? 'Home' : path;
  const [view, sub = ''] = hash.split('/');
  const name = view === 'ai' && sub === 'connect' ? 'Connect' : [VIEW_NAMES[view] || view, sub && (STUDIO_NAMES[sub] || sub.replace(/-/g, ' '))].filter(Boolean).join(' › ');
  return path === '/' ? name : `${path} ${name}`;
}
const ENDED = { 'needs sign-in': 'asked to sign in', 'needs Pro': 'asked to go Pro', 'limit reached': 'hit the free limit', failed: 'didn’t work' };
/** One step in words: "Opened Discover", "Résumé review (asked to sign in)". */
function stepText(s) {
  if (s.kind !== 'tool') return `Opened ${pageLabel(s.path)}`;
  return ENDED[s.result] ? `${s.what} (${ENDED[s.result]})` : s.what;
}
const clock = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
function lasted(a, b) {
  const min = Math.round((new Date(b) - new Date(a)) / 60000);
  return min < 1 ? 'under a minute' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** The recent visits, each a line that opens into every step it took. */
function journeys(list) {
  const wrap = el('div', null, 'adm-journeys');
  const tools = el('div', null, 'adm-tools adm-journey-filters');
  const box = (label) => {
    const l = el('label', null, 'adm-check');
    const i = el('input');
    i.type = 'checkbox';
    l.append(i, el('span', label));
    tools.append(l);
    return i;
  };
  const onlyGuests = box('Only visitors who never signed in');
  const onlyTools = box('Only visits that used a tool');
  const rows = el('div', null, 'adm-journey-list');
  const paint = () => {
    const shown = list.filter((j) => (!onlyGuests.checked || !j.signedIn) && (!onlyTools.checked || Number(j.tools) > 0));
    rows.replaceChildren(...(shown.length ? shown.map(journey) : [el('p', 'No visits match.', 'adm-sub')]));
  };
  onlyGuests.addEventListener('change', paint);
  onlyTools.addEventListener('change', paint);
  paint();
  wrap.append(tools, rows);
  return wrap;
}

function journey(j) {
  const steps = Array.isArray(j.steps) ? j.steps : [];
  const last = steps[steps.length - 1];
  const d = el('details', null, `adm-journey${j.signedIn ? ' signed' : ''}`);
  const s = el('summary');
  const where = [j.source, j.device + (j.country ? `, ${j.country}` : '')].filter(Boolean).join(' · ');
  s.append(
    el('time', when(j.start)),
    el('strong', where),
    el('span', `${num(j.pages)} ${Number(j.pages) === 1 ? 'page' : 'pages'}, ${num(j.tools)} ${Number(j.tools) === 1 ? 'tool' : 'tools'}, ${lasted(j.start, j.end)}`),
    el('span', last ? `Ended: ${stepText(last)}` : '', 'adm-journey-end'),
    el('em', j.signedIn ? 'Signed in' : 'Guest', 'adm-journey-who'),
  );
  const ol = el('ol', null, 'adm-steps');
  let wasIn = false;
  for (const st of steps) {
    const li = el('li', null, `adm-step kind-${st.kind === 'tool' ? 'tool' : 'page'}${ENDED[st.result] ? ' stopped' : ''}`);
    li.append(el('time', clock(st.at)), el('span', stepText(st)));
    if (st.signedIn && !wasIn) li.append(el('em', 'signed in', 'adm-step-note'));
    wasIn = !!st.signedIn;
    ol.append(li);
  }
  d.append(s, ol);
  return d;
}

function renderActivity(body) {
  loadDash(body).then((ok) => ok && paintActivity(body));
}

function paintActivity(body) {
  const events = Array.isArray(dash.activity?.events) ? dash.activity.events : [];
  const daily = Array.isArray(dash.activity?.daily) ? dash.activity.daily : [];
  const tools = el('div', null, 'adm-tools');
  const filter = el('select');
  filter.setAttribute('aria-label', 'Show');
  for (const [v, l] of [['all', 'Everything'], ['nov', 'Everything but “opened Internium”'], ['signup', 'New accounts'], ['ai', 'AI tools'], ['saved', 'Saved and tracked'], ['work', 'Work saved'], ['subscription', 'Subscriptions and pilot'], ['feedback', 'Feedback']]) filter.append(Object.assign(el('option', l), { value: v }));
  filter.value = 'nov';
  tools.append(filter, refreshButton(body, paintActivity));
  const list = el('div');
  const paint = () => {
    const f = filter.value;
    const rows = events.filter((e) =>
      f === 'all' ? true
      : f === 'nov' ? e.kind !== 'visit'
      : f === 'saved' ? ['saved', 'application', 'application_update'].includes(e.kind)
      : f === 'work' ? ['work', 'roadmap'].includes(e.kind)
      : f === 'subscription' ? ['subscription', 'pilot'].includes(e.kind)
      : e.kind === f);
    list.replaceChildren(timeline(rows));
  };
  filter.addEventListener('change', paint);
  paint();
  body.replaceChildren(
    barChart('AI tool uses per day', daily, (d) => Number(d.ai), (d) => `${shortDay(d.day)}: ${num(d.ai)} AI use${Number(d.ai) === 1 ? '' : 's'}.`),
    block('Last 30 days, newest first', el('p', 'From what Internium keeps for each account: sign-ups, days opened, saves, tracked applications, saved work, AI tools (counted per day), pilot, feedback and subscriptions. Searches and pages viewed aren’t recorded.', 'adm-sub'), tools, list),
  );
}

function renderCheckout(body) {
  loadDash(body).then((ok) => ok && paintCheckout(body));
}

function paintCheckout(body) {
  const people = Array.isArray(dash.people) ? dash.people : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const nodes = [];
  if (dash.checkouts === null) nodes.push(block('Checkout tries', el('p', 'Stripe isn’t connected (no STRIPE_SECRET_KEY), so there’s nothing to show.', 'adm-sub')));
  else if (dash.checkouts?.error) nodes.push(block('Checkout tries', el('p', `Couldn’t ask Stripe: ${dash.checkouts.error}`, 'adm-empty')));
  else {
    const rows = dash.checkouts || [];
    const paid = rows.filter((c) => c.paid);
    const left = rows.filter((c) => !c.paid && c.status === 'expired');
    const open = rows.filter((c) => !c.paid && c.status === 'open');
    const students = new Set(rows.map((c) => c.user_id).filter(Boolean));
    nodes.push(
      statRow([
        ['Opened checkout', num(rows.length), `${num(students.size)} student${students.size === 1 ? '' : 's'}`],
        ['Paid', num(paid.length), paid.length ? `$${paid.reduce((a, c) => a + c.amount, 0).toFixed(2)} in all` : 'none yet'],
        ['Left without paying', num(left.length), 'Stripe closes an unpaid checkout after 24 hours'],
        ['Still open', num(open.length), 'opened in the last 24 hours'],
      ]),
      block(
        'Every checkout, newest first',
        rows.length
          ? table(['When', 'Student', 'Plan', '#Amount', 'What happened'], rows.map((c) => [when(c.at), byId.get(c.user_id)?.email || c.email || '(unknown)', c.plan || 'Pro', `${c.currency === 'USD' ? '$' : `${c.currency} `}${c.amount.toFixed(2)}`, c.paid ? 'Paid' : c.status === 'open' ? 'On the checkout page (or left in the last 24 h)' : 'Left without paying']))
          : el('p', 'Nobody has opened checkout yet. A row appears here each time a student presses a Pro plan’s button and reaches Stripe.', 'adm-sub'),
        el('p', 'From Stripe: each time someone pressed Upgrade and reached Stripe’s payment page.', 'fine'),
      ),
    );
  }
  const subs = people.filter((p) => p.subscription);
  nodes.push(
    block(
      'Pro subscriptions',
      subs.length
        ? table(['Student', 'Plan', 'Status', 'Renews or ends'], subs.map((p) => [p.email, p.subscription.plan || 'pro', `${p.subscription.status}${p.subscription.cancelling ? ', cancelling' : ''}`, day(p.subscription.ends)]))
        : el('p', 'No subscriptions yet.', 'adm-sub'),
    ),
  );
  const top = el('div', null, 'adm-tools');
  top.append(refreshButton(body, paintCheckout));
  body.replaceChildren(top, ...nodes);
}

// ---- Feedback: the "Send feedback" form, plus what pilot students answered ---------------
const KIND = { idea: 'Idea', problem: 'Problem', praise: 'Liked', other: 'Other' };
async function renderFeedback(body) {
  body.replaceChildren(el('p', 'Loading…', 'fine'));
  let fb;
  try {
    fb = await api('feedback');
  } catch (err) {
    body.replaceChildren(el('p', `Couldn’t load feedback (${err.message}). ${RUN_020}`, 'adm-empty'));
    return;
  }
  const site = Array.isArray(fb.site) ? fb.site : [];
  const pilot = Array.isArray(fb.pilot) ? fb.pilot : [];
  const tools = el('div', null, 'adm-tools');
  const filter = el('select');
  filter.setAttribute('aria-label', 'Show');
  for (const [v, l] of [['open', 'New and seen'], ['new', 'New only'], ['all', 'All, including done']]) filter.append(Object.assign(el('option', l), { value: v }));
  tools.append(filter);
  const list = el('div', null, 'adm-list');
  const paint = () => {
    const rows = site.filter((f) => (filter.value === 'all' ? true : filter.value === 'new' ? f.status === 'new' : f.status !== 'done'));
    if (!rows.length) return list.replaceChildren(el('p', site.length ? 'Nothing here. Change “Show” to see the rest.' : 'No feedback yet. Students send it from “Send feedback” at the bottom of Home and Profile.', 'adm-sub'));
    list.replaceChildren(
      ...rows.map((f) => {
        const one = el('section', null, `adm-mail adm-feedback status-${f.status}`);
        const top = el('div', null, 'adm-card-top');
        const who = el('div');
        who.append(el('strong', `${KIND[f.kind] || f.kind} · ${f.account || f.email || 'No email given'}`), el('small', ` ${when(f.created_at)}${f.page ? ` · from ${f.page}` : ''}`, 'adm-sub'));
        const acts = el('div', null, 'row-actions');
        acts.append(el('span', f.status === 'new' ? 'New' : f.status === 'seen' ? 'Seen' : 'Done', `adm-chip ${f.status === 'new' ? 'active' : ''}`));
        for (const [s, label] of [['seen', 'Mark seen'], ['done', 'Done'], ['new', 'Mark new']]) {
          if (s === f.status) continue;
          const b = el('button', label, 'button ghost small');
          b.type = 'button';
          b.addEventListener('click', async () => {
            b.disabled = true;
            try {
              await api(`feedback/${f.id}`, { method: 'PATCH', body: { status: s } });
              f.status = s;
              paint();
            } catch (err) {
              toast(err.message);
              b.disabled = false;
            }
          });
          acts.append(b);
        }
        const reply = f.account || f.email;
        if (reply) {
          const a = el('a', 'Reply', 'button ghost small');
          a.href = `mailto:${reply}?subject=${encodeURIComponent('Your Internium feedback')}`;
          acts.append(a);
        }
        top.append(who, acts);
        one.append(top, el('p', f.message));
        return one;
      }),
    );
  };
  filter.addEventListener('change', paint);
  paint();
  const fresh = site.filter((f) => f.status === 'new').length;
  const nodes = [block(`From the feedback form (${site.length}${fresh ? `, ${fresh} new` : ''})`, tools, list)];
  if (pilot.length) {
    const full = pilot.filter((f) => f.kind === 'full');
    const quick = pilot.filter((f) => f.kind === 'quick');
    if (full.length)
      nodes.push(block(`Pilot feedback (${full.length})`, table(['When', 'Student', 'Without Internium', 'Fair price', 'Helped most', 'Confusing or broken'], full.map((f) => [day(f.created_at), f.email, MISS[f.answers.missing] || '', FAIR[f.answers.price || ''] || '', f.answers.best || '', f.answers.problem || '']))));
    if (quick.length)
      nodes.push(block('Pilot quick answers after a result', table(['When', 'Tool', 'Useful?', 'Comment', 'Student'], quick.map((f) => [day(f.created_at), f.answers.tool === 'scout' ? 'Local Scout' : 'Connect', f.answers.useful ? 'Yes' : 'Not really', f.answers.note || '', f.email]))));
  }
  body.replaceChildren(...nodes);
}

// Module scripts run after the deferred Supabase script, so the page is ready here.
start();
mountBrandMarks();
