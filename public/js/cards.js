// One opportunity card, used by search results (and anything else that lists results).
// Head: a monogram, the title, "Company · City, ST" and the save bookmark. Then the facts
// (pay, remote, season, deadline), the receipt saying where it came from, and the way out.
// The whole card opens the listing sheet; the title stays a real link to the posting.
import { personPhoto, contactLinks } from './person-photo.js';
import { el, externalLink, safeLink, shortDate, toast, reducedMotion } from './ui.js';
import { getState, isSaved, toggleSave, track, subscribe } from './store.js';
import { writeToProfessor } from './pro.js';
import { workspaceHref } from './workspace.js';
import { noteTool } from './visit.js';
import { icon } from './icons.js';
import { moment } from './moments.js';
import { openListing } from './listing-sheet.js';
import { signInDialog } from './profile.js';
import { kindOf, KIND_LABEL, hostOf, titleOf, monogram, whereLine, receiptOf, factChips } from './facts.js';

const SIGNALS = {
  live_posting: ['open', 'Live job posting'],
  active_award: ['open', 'Currently funded'],
  new_funding: ['open', 'New grant'],
  open_signal: ['open', 'Open wording found'],
  closed_signal: ['closed', 'Says applications are closed'],
};

const MATCH = {
  platinum: { label: 'Exact match', why: 'Every word you searched for is in the title.' },
  gold: { label: 'Strong match', why: 'This listing fits everything you searched for.' },
  silver: { label: 'Related', why: 'Matches part of your search.' },
};

/** Save or unsave, with the shortlist's own words. Returns the new state. */
export function saveResult(r, { from = 'discover' } = {}) {
  const on = toggleSave(r);
  if (on) {
    moment('save', { from });
    const st = getState();
    if (st.accounts && !st.user && st.saved.length === 2)
      toast('Keep your list on every device. Free account.', {
        label: 'Sign in',
        onClick: () => signInDialog({ why: 'Keep your shortlist and applications on every device. What you saved here moves into your account.' }),
      });
    else toast('Saved to your shortlist.', location.hash.startsWith('#saved') ? undefined : { label: 'See it', href: '#saved' });
  } else if (!isSaved(r.id)) {
    toast('Removed from your shortlist.', { label: 'Undo', onClick: () => !isSaved(r.id) && toggleSave(r) });
  }
  return on;
}

function syncSave(b) {
  const on = isSaved(b.dataset.sid);
  if (b.getAttribute('aria-pressed') === String(on)) return;
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', (on ? 'Saved. Remove from your shortlist: ' : 'Save to your shortlist: ') + (b.dataset.title || ''));
  b.title = on ? 'Saved' : 'Save';
  const text = b.querySelector('.save-text');
  if (text) text.textContent = on ? 'Saved' : 'Save';
}
// Saved from anywhere (a card, the sheet, the shortlist, another device): every bookmark on the page stays in step.
subscribe(() => {
  for (const b of document.querySelectorAll('.save-button[data-sid]')) syncSave(b);
});

/** The bookmark: fills with a small spring when saved. */
export function saveButton(r, { from = 'discover', label = false } = {}) {
  const b = el('button', null, `save-button${label ? ' with-label' : ''}`);
  b.type = 'button';
  b.dataset.sid = r.id;
  b.dataset.title = titleOf(r);
  b.append(icon('bookmark'));
  if (label) b.append(el('span', '', 'save-text'));
  const sync = () => syncSave(b);
  sync();
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const on = saveResult(r, { from });
    sync();
    if (on && !reducedMotion()) {
      b.classList.remove('pop');
      void b.offsetWidth;
      b.classList.add('pop');
    }
  });
  return b;
}

export function trackButton(r, cls = 'button small ghost') {
  const b = el('button', 'Add to Applications', cls);
  b.type = 'button';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const result = track(r);
    if (result === 'full') return toast('Applications is full. Remove an old one first.');
    toast(result === 'added' ? 'Added to Applications.' : 'Already in Applications.', { label: 'Start applying', href: workspaceHref(r.id) });
  });
  return b;
}

/** A small mark for the kind: warm white for internships, amber for programs, silver-blue for labs. */
function kindMark(kind) {
  const s = el('span', KIND_LABEL[kind], `card-kind k-${kind}`);
  return s;
}

/**
 * @param r opportunity from /api/internships, /api/research or /api/search (or a saved snapshot)
 * @param opts.select optional { checked, onChange } to show a compare checkbox
 * @param opts.from where the card is ('discover', 'saved', …), for the listing sheet and moments
 * @param opts.onHover optional (r) => void, e.g. to flare the result's city on the map
 */
export function opportunityCard(r, opts = {}) {
  const kind = kindOf(r);
  const legacy = kind === 'lab' ? 'lab' : kind === 'internship' ? 'internship' : kind === 'program' ? 'research' : 'other';
  const card = el('article', null, `card result-card kind-${legacy} k-${kind}`);
  const from = opts.from || 'discover';

  // ---- Head
  const head = el('div', null, 'card-head');
  const mono = el('span', monogram(hostOf(r)), 'ds-mono');
  mono.setAttribute('aria-hidden', 'true');
  const id = el('div', null, 'card-id');
  const kicker = el('p', null, 'card-kicker');
  kicker.append(kindMark(kind));
  // Only a looser match is worth a word; exact and strong matches are what a list is expected to be.
  if (MATCH[r.match] && r.match === 'silver') {
    const m = el('span', MATCH[r.match].label, `card-match match-${r.match}`);
    m.title = MATCH[r.match].why;
    kicker.append(m);
  }
  const title = el('h3', null, 'card-title');
  const link = externalLink(titleOf(r), r.url, 'card-link-main');
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button > 0) return; // a new tab, as asked
    e.preventDefault();
    openListing(r, { from, returnFocus: link });
  });
  title.append(link);
  id.append(kicker, title);
  const where = whereLine(r);
  if (where) id.append(el('p', where, 'card-where'));
  head.append(mono, id);
  if (opts.select) {
    const label = el('label', null, 'pick');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = opts.select.checked;
    box.setAttribute('aria-label', `Compare: ${titleOf(r)}`);
    box.addEventListener('change', () => opts.select.onChange(box.checked, box));
    label.append(box, el('span', 'Compare'));
    head.append(label);
  }
  head.append(saveButton(r, { from }));
  card.append(head);

  // ---- Who runs it, right in the list: their photo (from their own university page) and name.
  const person = (r.group === 'labs' || r.group === 'programs') && r.pi ? { name: r.pi, org: r.institution || r.host || '' } : null;
  if (person) {
    const row = el('div', null, 'card-person');
    const text = el('div', null, 'card-person-text');
    text.append(el('span', r.group === 'labs' ? 'Professor' : 'Program director', 'card-person-role'), el('strong', person.name), el('span', person.org, 'fine'));
    row.append(personPhoto(person, { size: 'sm', watch: row }), text);
    card.append(row);
  }

  // ---- What it is, in a few lines (internship records only repeat the company and place).
  let snippet = r.snippet || '';
  const named = r.group === 'labs' && r.pi && r.projectTitle;
  if (named) snippet = snippet.replace(/^New grant: “[^”]*”\.\s*/, '');
  if (person) snippet = snippet.replace(/\s*Run by [^.]+\./, '');
  snippet = snippet.replace(/^[^.]*?,\s[A-Z]{2}\.\s*/, '').replace(/^Under \d+ miles? from the place you picked\.\s*/, '').trim();
  if (snippet && kind !== 'internship') card.append(el('p', snippet, 'snippet'));

  // ---- Facts
  const chips = factChips(r);
  const [signalClass, signalText] = SIGNALS[r.status] || ['unknown', 'Availability not stated'];
  if (signalClass === 'closed') chips.unshift({ text: signalText, tone: 'closed' });
  if (chips.length) {
    const row = el('div', null, 'card-facts');
    for (const c of chips) row.append(el('span', c.text, `ds-badge${c.tone ? ` ${c.tone}` : ''}`));
    card.append(row);
  }
  const rc = receiptOf(r);
  card.append(el('p', rc.text, `ds-receipt-line${rc.live ? ' live' : ''}`));

  // ---- More info: each source's own words, labelled for what they really are.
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

  // ---- Ways out
  const extras = el('div', null, 'card-extras');
  // A live posting's only detail is its receipt, already on the card; the sheet has the full trail.
  if (r.group !== 'listings') extras.append(details);
  // Award records link to the grant page; help students find the program or lab itself.
  if (r.group === 'programs' && /(^|\.)(nsf|nih)\.gov$/.test(new URL(r.url, location.href).hostname)) {
    const q = `${r.host} ${r.title} summer research program`;
    extras.append(externalLink('Find the program’s website', 'https://www.google.com/search?q=' + encodeURIComponent(q), 'card-link'));
  }
  if (r.group === 'labs' && r.pi) {
    const q = `${r.pi} lab ${r.institution || r.title.split(', ').slice(1).join(', ')}`;
    extras.append(externalLink('Find the lab’s website', 'https://www.google.com/search?q=' + encodeURIComponent(q), 'card-link'));
  }
  if (extras.childElementCount) card.append(extras);

  // The way out to the posting or the program's own page, as a button: a linked title is easy to miss.
  const official = /(^|\.)(nsf|nih)\.gov$/.test(new URL(r.url || '/', location.href).hostname);
  let open = null;
  if (safeLink(r.url) && !official && r.group !== 'labs') {
    open = externalLink(r.group === 'programs' ? 'Official page' : 'View and apply', r.url, 'button small card-open');
    open.append(icon('arrow', 'icon out'));
    open.addEventListener('click', (e) => {
      e.stopPropagation();
      noteTool(r.group === 'programs' ? 'Opened a program’s official page' : 'Opened a posting');
    });
  }

  const foot = el('div', null, 'card-foot');
  const actions = el('div', null, 'card-actions');
  if (open) actions.append(open);
  if (r.group === 'labs' && r.pi) {
    const write = el('button', 'Write to this professor', 'button small pro-action');
    write.type = 'button';
    write.append(el('span', 'Pro', 'pro-badge'));
    write.addEventListener('click', (e) => {
      e.stopPropagation();
      writeToProfessor(r);
    });
    actions.append(write);
  }
  actions.append(trackButton(r));
  foot.append(
    actions,
    el(
      'span',
      r.savedAt
        ? `Saved ${shortDate(r.savedAt)}`
        : r.awardDate
          ? `Awarded ${shortDate(r.awardDate)}`
          : r.postedAt
            ? `Posted ${shortDate(r.postedAt)}`
            : r.fundedThrough
              ? `Funded through ${shortDate(r.fundedThrough)}`
              : `Found ${shortDate(r.foundAt)}`,
      'card-date fine',
    ),
  );
  card.append(foot);

  // The rest of the card opens the sheet too (but not its own buttons, links and details).
  card.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.target.closest('a, button, input, label, details, summary, select, textarea, .person-photo')) return;
    if (getSelection()?.toString()) return; // they were selecting text
    openListing(r, { from, returnFocus: link });
  });
  if (opts.onHover) card.addEventListener('pointerenter', () => opts.onHover(r));
  return card;
}

/** A card-shaped placeholder of the same height, for loading ("lights warming"). */
export function cardSkeleton(i = 0) {
  const s = el('div', null, 'card result-card skeleton-card');
  s.setAttribute('aria-hidden', 'true');
  s.style.setProperty('--i', i);
  const head = el('div', null, 'card-head');
  const lines = el('div', null, 'sk-lines');
  lines.append(el('span', null, 'ds-skel line w40'), el('span', null, 'ds-skel line w80 tall'), el('span', null, 'ds-skel line w55'));
  head.append(el('span', null, 'ds-skel sk-mono'), lines);
  const facts = el('div', null, 'sk-facts');
  facts.append(el('span', null, 'ds-skel sk-chip'), el('span', null, 'ds-skel sk-chip w2'));
  const foot = el('div', null, 'sk-foot');
  foot.append(el('span', null, 'ds-skel sk-btn'), el('span', null, 'ds-skel sk-btn ghost'));
  s.append(head, facts, el('span', null, 'ds-skel line w70'), foot);
  return s;
}
