// One opportunity card, used by search results and the Saved page.
import { personPhoto, contactLinks } from './person-photo.js';
import { el, externalLink, shortDate, toast } from './ui.js';
import { isSaved, toggleSave, track } from './store.js';
import { writeToProfessor } from './pro.js';
import { workspaceHref } from './workspace.js';
import { noteTool } from './visit.js';

const SIGNALS = {
  live_posting: ['open', 'Live job posting'],
  active_award: ['open', 'Currently funded'],
  new_funding: ['open', 'New grant'],
  open_signal: ['open', 'Open wording found'],
  closed_signal: ['closed', 'Says applications are closed'],
};

const RIBBON =
  '<svg viewBox="0 0 20 28" aria-hidden="true"><path d="M2 1h16v25l-8-6-8 6z"/></svg>';

function ribbonButton(r) {
  const b = el('button', null, 'ribbon');
  b.type = 'button';
  b.innerHTML = RIBBON; // static markup only
  const sync = () => {
    const on = isSaved(r.id);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', (on ? 'Remove from saved: ' : 'Save: ') + r.title);
    b.title = on ? 'Saved' : 'Save';
  };
  sync();
  b.addEventListener('click', () => {
    const on = toggleSave(r);
    sync();
    if (on) {
      b.classList.remove('drop');
      void b.offsetWidth;
      b.classList.add('drop');
    }
    toast(on ? 'Saved.' : 'Removed from saved.');
  });
  return b;
}

export function trackButton(r) {
  const b = el('button', 'Add to Applications', 'button small ghost');
  b.type = 'button';
  b.addEventListener('click', () => {
    const result = track(r);
    if (result === 'full') return toast('Applications is full. Remove an old one first.');
    toast(result === 'added' ? 'Added to Applications.' : 'Already in Applications.', { label: 'Start applying', href: workspaceHref(r.id) });
  });
  return b;
}

const MATCH = {
  platinum: { label: 'Platinum match', why: 'Every word you searched for is in the title.' },
  gold: { label: 'Gold match', why: 'This listing fits everything you searched for.' },
  silver: { label: 'Silver match', why: 'Matches part of your search.' },
};

/**
 * @param r opportunity from /api/search (or a saved snapshot)
 * @param opts.select optional { checked, onChange } to show a compare checkbox
 */
export function opportunityCard(r, opts = {}) {
  const kind = r.group === 'labs' ? 'lab' : /intern/i.test(r.kind || '') ? 'internship' : /research/i.test(r.kind || '') ? 'research' : 'other';
  const card = el('article', null, `card kind-${kind}`);

  const head = el('div', null, 'card-head');
  head.append(el('span', r.kind || 'Opportunity', 'kind'));
  if (MATCH[r.match]) {
    const m = el('span', MATCH[r.match].label, `match match-${r.match}`);
    m.title = MATCH[r.match].why;
    head.append(m);
  }
  if (r.season) head.append(el('span', r.season, 'season'));
  head.append(el('span', r.host || '', 'host'));
  if (opts.select) {
    const label = el('label', null, 'pick');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = opts.select.checked;
    box.addEventListener('change', () => opts.select.onChange(box.checked, box));
    label.append(box, el('span', 'Compare'));
    head.append(label);
  }
  head.append(ribbonButton(r));

  const title = el('h3');
  // A lab's title is its research project; who runs it has its own row below.
  const named = r.group === 'labs' && r.pi && r.projectTitle;
  title.append(externalLink(named ? r.projectTitle : r.title || r.url, r.url));

  card.append(head, title);
  // Who runs it, right in the list: their photo (from their own university page) and name.
  const person = (r.group === 'labs' || r.group === 'programs') && r.pi ? { name: r.pi, org: r.institution || r.host || '' } : null;
  if (person) {
    const row = el('div', null, 'card-person');
    const text = el('div', null, 'card-person-text');
    text.append(el('span', r.group === 'labs' ? 'Professor' : 'Program director', 'card-person-role'), el('strong', person.name), el('span', person.org, 'fine'));
    row.append(personPhoto(person, { size: 'sm', watch: row }), text);
    card.append(row);
  }
  let snippet = r.snippet || 'Open the listing for details.';
  if (named) snippet = snippet.replace(/^New grant: “[^”]*”\.\s*/, '');
  if (person) snippet = snippet.replace(/\s*Run by [^.]+\./, '');
  card.append(el('p', snippet, 'snippet'));

  const [signalClass, signalText] = SIGNALS[r.status] || ['unknown', 'Availability not stated'];
  const signal = el('p', null, `signal ${signalClass}`);
  signal.append(el('mark', signalText));
  card.append(signal);

  // Each source gets labels that say what the details really are.
  const layouts = {
    labs: {
      summary: 'Show details',
      rows: [['Grant', r.evidence], ['Funding', r.fundingEvidence], ['How to get in', r.eligibilityEvidence]],
      note: 'From NIH and NSF grant records. This is not a job posting.',
    },
    programs: {
      summary: 'Show details',
      rows: [['Funding period', r.evidence], ['Deadline', r.deadlineEvidence], ['Stipend', r.fundingEvidence], ['Who can apply', r.eligibilityEvidence]],
      note: 'From NSF and NIH award records. Check the program’s site for this year’s dates.',
    },
    listings: {
      summary: 'Show details',
      rows: [['Status', r.evidence]],
      note: 'From the employer’s own job board. Open the posting for pay, dates and requirements.',
    },
  };
  const layout =
    layouts[r.group] ||
    (r.status === 'live_posting'
      ? layouts.listings
      : {
          summary: 'Show what the page says',
          rows: [['Availability', r.evidence], ['Deadline', r.deadlineEvidence], ['Funding', r.fundingEvidence], ['Eligibility', r.eligibilityEvidence]],
          note: 'Short excerpts from the page, not verified facts. Pages can describe past cycles.',
        });
  const rows = layout.rows.filter(([, v], i) => v || !r.group || i === 0);
  const found = rows.filter(([, v]) => v).length;
  const details = el('details', null, 'evidence');
  details.append(el('summary', person ? `More info${found ? ` (${found})` : ''}` : found ? `${layout.summary} (${found})` : layout.summary));
  // More info: how to reach them. The email from the grant record, else from their page or a directory;
  // LinkedIn and their page when we find them. Nothing found means nothing shown.
  if (person)
    details.addEventListener('toggle', () => {
      if (!details.open || details.dataset.looked) return;
      details.dataset.looked = '1';
      details.querySelector('summary').after(contactLinks(person, { known: { email: r.email || '' } }));
    });
  const dl = el('dl');
  for (const [label, value] of rows) {
    dl.append(el('dt', label), el('dd', value || 'Not found on the page. Check the listing.', value ? '' : 'missing'));
  }
  details.append(dl, el('p', layout.note, 'fine'));
  card.append(details);

  // Award records link to the grant page; help students find the program or lab itself.
  if (r.group === 'programs' && /(^|\.)(nsf|nih)\.gov$/.test(new URL(r.url, location.href).hostname)) {
    const q = `${r.host} ${r.title} summer research program`;
    card.append(externalLink('Find the program’s website', 'https://www.google.com/search?q=' + encodeURIComponent(q), 'card-link'));
  }
  if (r.group === 'labs' && r.pi) {
    const q = `${r.pi} lab ${r.institution || r.title.split(', ').slice(1).join(', ')}`;
    card.append(externalLink('Find the lab’s website', 'https://www.google.com/search?q=' + encodeURIComponent(q), 'card-link'));
    const write = el('button', 'Write to this professor', 'button small pro-action');
    write.type = 'button';
    write.append(el('span', 'Pro', 'pro-badge'));
    write.addEventListener('click', () => writeToProfessor(r));
    card.append(write);
  }

  // The way out to the posting or the program's own page, as a button: a linked title is easy to miss.
  const official = /(^|\.)(nsf|nih)\.gov$/.test(new URL(r.url || '/', location.href).hostname);
  let open = null;
  if (r.url && !official && r.group !== 'labs') {
    open = externalLink(r.group === 'programs' ? 'Official page' : 'View and apply', r.url, 'button small card-open');
    open.addEventListener('click', () => noteTool(r.group === 'programs' ? 'Opened a program’s official page' : 'Opened a posting'));
  }

  const foot = el('div', null, 'card-foot');
  foot.append(
    el(
      'span',
      r.savedAt
        ? `Saved ${shortDate(r.savedAt)}${r.deadline ? `, apply by ${shortDate(r.deadline + 'T12:00:00')}` : ''}`
        : r.deadline
          ? `Apply by ${shortDate(r.deadline + 'T12:00:00')}`
        : r.awardDate
          ? `Awarded ${shortDate(r.awardDate)}`
          : r.fundedThrough
            ? `Funded through ${shortDate(r.fundedThrough)}`
            : r.postedAt
              ? `Posted ${shortDate(r.postedAt)}`
              : `Found ${shortDate(r.foundAt)}`,
      'fine',
    ),
    trackButton(r),
  );
  if (open) foot.append(open);
  card.append(foot);
  return card;
}
