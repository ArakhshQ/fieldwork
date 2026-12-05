import { mountBrandMarks } from './brand.js';
// A school's agreement: the order form, the terms, and online acceptance.
const root = document.getElementById('ct');
const token = location.pathname.split('/').pop();
const PLAN = { pilot: 'Pilot (one semester)', department: 'Department', campus: 'Campus', custom: 'Custom' };
const money = (n) => `$${Number(n || 0).toLocaleString('en-US')}`;
const day = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function section(title, ...children) {
  const s = el('section', null, 'ct-section');
  s.append(el('h2', title), ...children);
  return s;
}
function para(text) {
  return el('p', text);
}

document.getElementById('ct-print').addEventListener('click', () => window.print());

async function load() {
  let c;
  try {
    const res = await fetch(`/api/contract/${encodeURIComponent(token)}`);
    c = await res.json();
    if (!res.ok) throw new Error(c.error || 'This agreement couldn’t be loaded.');
  } catch (err) {
    root.replaceChildren(el('h1', 'Agreement not available'), el('p', err.message, 'ct-lead'));
    return;
  }
  render(c);
}

function render(c) {
  const head = el('header', null, 'ct-head');
  head.append(el('p', 'Internium for Schools', 'ct-kicker'), el('h1', `Agreement with ${c.schoolName}`));
  head.append(
    el(
      'p',
      c.status === 'sent'
        ? 'Please read the order and the terms below. To accept, sign at the bottom of the page.'
        : `Signed by ${c.accepted?.name}${c.accepted?.title ? `, ${c.accepted.title}` : ''}, on ${day(c.accepted?.at)}.`,
      'ct-lead',
    ),
  );

  // The order
  const order = el('dl', null, 'ct-order');
  const row = (k, v) => {
    if (v === '' || v == null) return;
    const d = el('div');
    d.append(el('dt', k), el('dd', v));
    order.append(d);
  };
  row('Provider', c.provider);
  row('School', c.schoolName);
  row('School contact', [c.contactName, c.contactEmail].filter(Boolean).join(', '));
  row('First staff administrator', c.staffEmail);
  row('Plan', PLAN[c.plan] || c.plan);
  row('Students covered', `Up to ${Number(c.seats).toLocaleString('en-US')} students`);
  row('Student email domains', (c.domains || []).join(', '));
  row('AI credits', `A shared pool of ${Number(c.pool).toLocaleString('en-US')} credits a month; up to 300 per student a month`);
  const extras = [c.small ? `${c.small} × 10,000 extra credits a month` : '', c.large ? `${c.large} × 50,000 extra credits a month` : '', c.launch ? 'Launch support' : ''].filter(Boolean);
  row('Add-ons', extras.join('; ') || 'None');
  row('Term', `${day(c.startsOn)} to ${day(c.endsOn)}${c.years === 2 ? ' (two-year agreement)' : ''}`);
  row('Fee', c.pricePerYear ? `${money(c.pricePerYear)} a year${c.years === 2 ? `, ${money(c.pricePerYear * 2)} in total` : ''}` : 'No charge (pilot)');
  row('Payment', c.pricePerYear ? `Invoiced once a year in advance. ${c.paymentTerms}.` : 'None');

  const terms = [
    section(
      '1. What Internium provides',
      para(
        `${c.provider === 'Internium' ? 'Internium' : `${c.provider} (“Internium”)`} gives every eligible student at ${c.schoolName} (“the School”) Internium Pro for the term, up to the number of students above. A student is eligible when they sign in with an email address at one of the School’s domains and enter the School’s access code. The School’s staff get the outcomes dashboard, the campus board, the local employer view and the faculty and staff list. Faculty and staff accounts don’t count toward the student limit.`,
      ),
    ),
    section(
      '2. Fees',
      para(
        c.pricePerYear
          ? `The School pays the fee above, invoiced once a year in advance, on the payment terms above. The price is fixed for the term. Taxes, if any, are added to the invoice.`
          : 'The pilot is free of charge. Nothing renews or is billed unless both parties sign a new agreement.',
      ),
    ),
    section(
      '3. AI credits',
      para(
        'Students’ AI tools draw on the School’s shared monthly pool of credits, which resets on the 1st of each month and doesn’t roll over. Each student can use up to 300 credits a month. If the pool runs out, AI tools pause for the School’s students until the next month; searching, saving and tracking keep working. The School can buy extra credits at any time.',
      ),
    ),
    section(
      '4. Student privacy',
      para(
        'Internium uses student information only to provide Internium to that student. It never sells student information and shows no advertising. School staff see only anonymous totals: any major or class year with fewer than 5 students is folded together or left out, and employers that fewer than 3 students found are not shown. Staff never see a student’s name, email address, résumé, emails, notes or applications. Students can delete their account and data at any time. Within 60 days after the term ends, Internium deletes the School’s dashboard records if the School asks. Internium will review and, where reasonable, sign the School’s own student-data agreement.',
      ),
    ),
    section(
      '5. The School’s part',
      para(
        'The School shares its access code only with eligible students, tells Internium promptly if the code is shared more widely (it can be changed at any time), and makes sure that openings posted on its campus board are real and accurate.',
      ),
    ),
    section(
      '6. Ending the agreement',
      para(
        'The agreement does not renew automatically. Either party may end it if the other seriously breaks it and doesn’t fix the problem within 30 days of written notice. If Internium stops providing the service before the term ends for any reason other than the School’s breach, it refunds the unused part of any prepaid fee. When the agreement ends, students keep the free version of Internium and their own saved work.',
      ),
    ),
    section(
      '7. No guarantees about outcomes',
      para(
        'Internium helps students find and apply for research positions and internships, but it doesn’t guarantee any interview, offer or other result. Listings come from third parties and may change. Apart from what this agreement says, the service is provided as it is.',
      ),
    ),
    section(
      '8. Limits on liability',
      para(
        'Neither party is liable for indirect or consequential losses. Each party’s total liability under this agreement is limited to the fees the School paid in the 12 months before the claim. These limits don’t apply to a party’s breach of the student privacy section or to anything that can’t be limited by law.',
      ),
    ),
    section(
      '9. General',
      para(
        `This agreement is governed by the laws of ${c.governingLaw || 'the state named by the parties'}. It is the whole agreement between the parties about Internium for Schools, and any change must be in writing and accepted by both. Accepting online, by typing a name below, counts as signing.`,
      ),
    ),
  ];

  const sign = el('section', null, 'ct-sign');
  if (c.status === 'sent') {
    sign.append(el('h2', 'Sign for the School'));
    const form = el('form', null, 'ct-form');
    form.noValidate = true;
    const field = (label, name, type = 'text', auto = '') => {
      const l = el('label', null, 'field');
      const i = el('input');
      i.name = name;
      i.type = type;
      i.required = true;
      if (auto) i.autocomplete = auto;
      l.append(el('span', label, 'field-label'), i);
      return l;
    };
    const agree = el('label', null, 'ct-agree');
    const box = el('input');
    box.type = 'checkbox';
    box.name = 'agree';
    agree.append(box, el('span', `I have read this agreement, I agree to it on behalf of ${c.schoolName}, and I am authorized to sign for the School.`));
    const status = el('p', null, 'form-error');
    status.setAttribute('role', 'status');
    const button = el('button', 'Sign and accept', 'button gold');
    form.append(field('Full name', 'name', 'text', 'name'), field('Job title', 'title', 'text', 'organization-title'), field('Work email', 'email', 'email', 'email'), agree, button, status);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      status.textContent = '';
      const data = Object.fromEntries(new FormData(form));
      button.disabled = true;
      button.textContent = 'Signing…';
      try {
        const res = await fetch(`/api/contract/${encodeURIComponent(token)}/accept`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: data.name, title: data.title, email: data.email, agree: box.checked }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Couldn’t sign. Try again.');
        render(body);
        window.scrollTo({ top: 0 });
      } catch (err) {
        button.disabled = false;
        button.textContent = 'Sign and accept';
        status.textContent = err.message;
      }
    });
    sign.append(form);
  } else {
    sign.append(el('h2', 'Signed'));
    const a = c.accepted || {};
    const dl = el('dl', null, 'ct-order');
    for (const [k, v] of [['Name', a.name], ['Title', a.title], ['Email', a.email], ['Signed on', a.at ? new Date(a.at).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' }) : '']]) {
      if (!v) continue;
      const d = el('div');
      d.append(el('dt', k), el('dd', v));
      dl.append(d);
    }
    sign.append(dl, el('p', 'Internium will set up your school and send your staff administrator the access code for your students.', 'fine'));
  }

  root.replaceChildren(head, section('The order', order), ...terms, sign);
}

load();
mountBrandMarks();
