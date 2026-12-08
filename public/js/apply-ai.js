// Apply with AI (Pro): the whole application in one go. The student sees what Internium will
// do, fills in anything it needs first, and presses Start. Internium then reads the listing,
// finds where to apply, tailors the résumé, fills in their form (every field, essays and a
// cover letter) or writes the email, sends the email from the student's Gmail with the résumé
// attached when they chose that, and puts everything in one application packet. When their
// form can't be submitted for them, the packet and the steps tell the student exactly what to
// paste where.
import { el, toast, safeLink, shortDate, externalLink } from './ui.js';
import { getState, getResume, setResume, saveProfile, updateApplication } from './store.js';
import { icon } from './icons.js';
import { proPost, profilePayload, creditCost, refillText, creditsLeft } from './pro.js';
import { gmailAvailable, connectGmail, sendGmail, validEmail } from './gmail.js';
import { getResumeFile, resumeFileCard } from './resume-file.js';
import { downloadDocx } from './docx.js';

const runs = new Map(); // application id -> { tasks: {key: {state, note}}, active }
const BRACKETS = /\[[^\]]{2,60}\]/;

function method(s) {
  const ap = s.apply || {};
  if (ap.method === 'email' || ap.method === 'online') return ap.method;
  if (ap.email && !ap.url) return 'email';
  if (ap.url) return 'online';
  return '';
}

/** What Internium will do, in order, for this application as it stands. */
export function planFor(a, s, { sendForMe = true } = {}) {
  const m = method(s);
  const cost = (k) => creditCost(k) || 0;
  return [
    { key: 'read', label: 'Read the listing', detail: 'Checks that you qualify, finds the deadline and everything they ask for.', credits: s.read ? 0 : cost('application'), done: !!s.read },
    { key: 'where', label: 'Find where to apply', detail: safeLink(a.url) ? 'The application form or the email address, straight from the listing page.' : `Looks up “${a.title}” on the web, then finds the form or email.`, credits: 0, done: !!(s.apply?.url || s.apply?.email) },
    { key: 'resume', label: 'Tailor your résumé', detail: 'Scores it against this listing and writes a tailored copy for this one. Your saved résumé stays as it is.', credits: s.review ? 0 : cost('review'), done: !!s.review },
    m === 'email'
      ? { key: 'write', label: 'Write your application email', detail: 'From your real profile and résumé. Nothing made up.', credits: s.email ? 0 : cost('email'), done: !!s.email }
      : { key: 'write', label: m === 'online' ? 'Fill in their application form' : 'Fill in their form, or write the email', detail: 'Every field, short answer and essay, plus a cover letter. If they take applications by email, it writes the email instead.', credits: s.form || s.email ? 0 : cost('form'), done: !!(s.form || s.email) },
    m === 'email'
      ? { key: 'send', label: sendForMe && gmailAvailable() ? 'Send it from your Gmail' : 'Get it ready to send', detail: sendForMe && gmailAvailable() ? 'With your résumé attached. It shows up in your Gmail “Sent” folder.' : 'You’ll check it and press Send.', credits: 0, done: !!s.submittedAt }
      : { key: 'send', label: 'Make your application packet', detail: 'One Word file with every answer and step-by-step instructions for submitting on their site, which only you can do.', credits: 0, done: !!s.packetAt || !!s.submittedAt },
    { key: 'follow', label: 'Set your follow-up', detail: 'A reminder a week after you apply, and a follow-up email drafted when it’s time.', credits: 0, done: !!s.submittedAt },
  ];
}

/** Things Internium needs before it starts. Each has a small form to fill it in right here. */
function missing(a, s, sendForMe) {
  const p = getState().profile;
  const out = [];
  const lacks = ['name', 'school', 'major'].filter((k) => !p[k]);
  if (lacks.length) out.push({ key: 'profile', blocking: true, fields: lacks });
  if (getResume().trim().length < 80) out.push({ key: 'resume', blocking: true });
  if (!safeLink(a.url) && a.title.trim().length < 6) out.push({ key: 'listing', blocking: true });
  if (sendForMe && gmailAvailable() && method(s) !== 'online') out.push({ key: 'file', blocking: false });
  return out;
}

const LABELS = { name: 'Your full name', school: 'Your school', major: 'Your field or major' };

function askProfile(fields, repaint) {
  const box = el('form', null, 'ai-need');
  box.append(el('h4', 'A few details for the form'));
  const inputs = {};
  for (const k of fields) {
    const l = el('label', LABELS[k]);
    const i = Object.assign(el('input'), { required: true, maxLength: 120, autocomplete: k === 'name' ? 'name' : 'off' });
    inputs[k] = i;
    l.append(i);
    box.append(l);
  }
  const save = el('button', 'Save', 'button small');
  box.append(save);
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    const p = { ...getState().profile };
    for (const [k, i] of Object.entries(inputs)) p[k] = i.value.trim();
    saveProfile(p);
    repaint();
  });
  return box;
}

function askResume(repaint) {
  const box = el('form', null, 'ai-need');
  box.append(el('h4', 'Your résumé text'), el('p', 'Internium writes from this, so nothing about you is made up. Paste it once; it’s saved to your profile.', 'fine'));
  const t = el('textarea');
  t.rows = 7;
  t.maxLength = 6000;
  t.required = true;
  t.placeholder = 'Paste the text of your résumé here.';
  const save = el('button', 'Save résumé', 'button small');
  box.append(t, save);
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    if (t.value.trim().length < 80) return toast('That looks too short for a résumé. Paste the whole thing.');
    setResume(t.value);
    repaint();
  });
  return box;
}

function askListing(a, repaint) {
  const box = el('form', null, 'ai-need');
  box.append(el('h4', 'Where is the listing?'), el('p', 'Add its link so Internium can read it.', 'fine'));
  const i = Object.assign(el('input'), { type: 'url', placeholder: 'https://…', required: true });
  const save = el('button', 'Save link', 'button small');
  box.append(i, save);
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!safeLink(i.value.trim())) return toast('Use a link that starts with https://');
    updateApplication(a.id, { url: i.value.trim() });
    repaint();
  });
  return box;
}

// ---- The application packet ---------------------------------------------------------------

/** Plain text for the Word packet: how to submit, then every answer in the order they ask. */
export function packetText(a, s, profile = getState().profile, email = getState().user?.email || '') {
  const lines = [];
  const r = s.read || {};
  const ap = s.apply || {};
  const f = s.form;
  const title = r.title || a.title;
  lines.push('APPLICATION PACKET', `${title}${r.organization ? ` at ${r.organization}` : ''}`, `Prepared by Internium on ${shortDate(new Date())}`, '');
  const due = r.deadline?.date || a.deadline;
  if (due) lines.push(`Deadline: ${shortDate(due + 'T12:00:00')}`);
  const link = f?.formUrl || ap.url || a.url;
  if (link) lines.push(`Apply here: ${link}`);
  if (ap.email) lines.push(`Email: ${ap.email}`);
  lines.push('', 'HOW TO SUBMIT');
  const steps = f?.steps?.length
    ? f.steps
    : method(s) === 'email'
      ? [`Email ${ap.email || 'them'} with the email below.`, 'Attach your résumé as a PDF with your name in the file name.', 'Send it, then press “I sent it myself” in Internium so it reminds you to follow up.']
      : ['Open the application link above.', 'Copy each answer below into the matching field.', 'Upload your résumé (and cover letter, if they ask) where the form asks for files.', 'Read everything once more, then submit.', 'Press “I submitted it” in Internium so it reminds you to follow up.'];
  steps.forEach((t, i) => lines.push(`${i + 1}. ${t}`));
  lines.push('', 'ABOUT YOU');
  for (const [k, v] of [
    ['Name', profile.name],
    ['Email', email],
    ['School', profile.school],
    ['Field', profile.major],
    ['Year', profile.level],
  ])
    if (v) lines.push(`${k}: ${v}`);
  if (f?.fields?.length) {
    lines.push('', 'THEIR FORM, FILLED IN');
    for (const x of f.fields) {
      lines.push('', `${x.label}${x.required ? ' (required)' : ''}`);
      if (x.type === 'file') lines.push(`Upload: ${x.why || 'a file'}`);
      else lines.push(x.answer || `Answer this yourself${x.why ? `: ${x.why}` : '.'}`);
    }
  }
  const qs = r.questions || [];
  if (qs.length) {
    lines.push('', 'SHORT ANSWERS AND ESSAYS');
    qs.forEach((q, i) => lines.push('', q.question, s.answers?.[i] ?? q.draft));
  }
  const cover = s.coverEdited ?? f?.coverLetter;
  if (cover) lines.push('', 'COVER LETTER', '', cover);
  if (s.email && method(s) === 'email') lines.push('', 'YOUR APPLICATION EMAIL', `Subject: ${s.email.subject}`, '', s.email.body);
  if (r.requirements?.length) {
    lines.push('', 'WHAT THEY ASK FOR');
    for (const q of r.requirements) lines.push(`- ${q.item}${q.detail ? `: ${q.detail}` : ''}`);
  }
  if (s.tailored) lines.push('', 'YOUR RÉSUMÉ, TAILORED FOR THIS ONE', '', s.tailored);
  lines.push('', 'Anything in [brackets] is for you to fill in. Check every answer before you submit.');
  return lines.join('\n');
}

const fileName = (a, what) => `${(getState().profile.name || 'Internium').replace(/\s+/g, '-')}-${what}-${(a.title || 'application').replace(/[^\w]+/g, '-').slice(0, 40)}.docx`;

/** Put the review's line changes into a copy of the résumé (the saved one isn't touched). */
export function tailoredCopy(resume, review) {
  let text = String(resume || '');
  for (const f of review?.fixes || []) if (f.original && f.suggestion && text.includes(f.original)) text = text.replace(f.original, f.suggestion);
  return text;
}

// ---- The run -------------------------------------------------------------------------------

async function run(a, ctx, { pasted, sendForMe }) {
  const { getAssist, setAssist, lookForLinks, markSubmitted, rerender } = ctx;
  const job = { active: true, tasks: {} };
  runs.set(a.id, job);
  const mark = (key, state, note = '') => {
    job.tasks[key] = { state, note };
    rerender();
  };
  const app = () => getState().applications.find((x) => x.id === a.id) || a;
  const listingOf = (r) => ({
    title: r?.title || app().title,
    organization: r?.organization || '',
    summary: r?.eligibility?.summary || '',
    requirements: (r?.requirements || []).map((x) => x.item),
    howToApply: getAssist(a.id).apply?.quote || '',
  });

  try {
    // 1. Read the listing (finding it first when there's only a title).
    if (!getAssist(a.id).read) {
      mark('read', 'busy', safeLink(app().url) ? 'Opening the listing…' : 'Looking the listing up on the web…');
      try {
        const res = await proPost('/api/pro/application', { url: safeLink(app().url) ? app().url : '', title: app().title, text: pasted || '', profile: profilePayload(), resume: getResume() });
        const application = res.application;
        const prev = getAssist(a.id).apply || {};
        const ap = application.apply || {};
        setAssist(a.id, {
          read: application,
          linksChecked: 'yes',
          apply: { ...prev, ...ap, url: ap.url || prev.url || '', email: ap.email || prev.email || '', method: ap.method !== 'unclear' ? ap.method : prev.method || '' },
        });
        const patch = {};
        if (res.found && !safeLink(app().url)) patch.url = res.found;
        if (application.deadline.date && app().status !== 'Applied') patch.deadline = application.deadline.date;
        if (Object.keys(patch).length) updateApplication(a.id, patch);
        const v = application.eligibility.verdict;
        mark('read', 'done', `${v === 'likely' ? 'You likely qualify' : v === 'unlikely' ? 'You may not qualify: check step 1' : 'Eligibility unclear'}${application.deadline.date ? ` · due ${shortDate(application.deadline.date + 'T12:00:00')}` : ''}`);
      } catch (e) {
        mark('read', 'stuck', e.message);
      }
    } else mark('read', 'done', 'Already read');

    // 2. Where to apply.
    let ap = getAssist(a.id).apply || {};
    if (!ap.url && !ap.email && safeLink(app().url)) {
      mark('where', 'busy', 'Looking for the application link and an email…');
      await lookForLinks(app());
      ap = getAssist(a.id).apply || {};
    }
    if (!ap.url && !ap.email && safeLink(app().url)) {
      // The listing page is often the form itself (Greenhouse, Lever and similar).
      setAssist(a.id, { apply: { ...ap, url: app().url, method: ap.method || 'online' } });
      ap = getAssist(a.id).apply;
    }
    const m = method(getAssist(a.id)) || 'online';
    if (m !== ap.method) setAssist(a.id, { apply: { ...ap, method: m } });
    mark('where', ap.url || ap.email ? 'done' : 'stuck', m === 'email' ? `By email to ${ap.email}` : ap.url ? `Online form · ${new URL(ap.url).hostname.replace(/^www\./, '')}` : 'No form or email found. Add one in step 1.');

    // 3. Tailor the résumé.
    if (!getAssist(a.id).review) {
      mark('resume', 'busy', 'Scoring your résumé against this listing…');
      try {
        const r = getAssist(a.id).read;
        const target = r ? `${r.title} at ${r.organization}. ${r.eligibility.summary} Asks for: ${r.requirements.map((x) => x.item).join(', ')}. ${r.tips.join(' ')}` : app().title;
        const { review } = await proPost('/api/pro/review', { kind: 'resume', text: getResume(), target, profile: profilePayload() });
        const kept = { score: review.score, headline: review.headline, fixes: review.fixes.slice(0, 4), tailoring: review.tailoring };
        setAssist(a.id, { review: kept, tailored: tailoredCopy(getResume(), kept) });
        mark('resume', 'done', `Scored ${review.score} of 100 · ${kept.fixes.length} line${kept.fixes.length === 1 ? '' : 's'} tailored`);
      } catch (e) {
        mark('resume', 'stuck', e.message);
      }
    } else {
      if (!getAssist(a.id).tailored) setAssist(a.id, { tailored: tailoredCopy(getResume(), getAssist(a.id).review) });
      mark('resume', 'done', 'Already tailored');
    }

    // 4. Write: their form, or the email.
    const s4 = getAssist(a.id);
    if (m === 'email') {
      if (!s4.email) {
        mark('write', 'busy', 'Writing your email…');
        try {
          const { email } = await proPost('/api/pro/apply-email', { listing: listingOf(s4.read), profile: profilePayload(), resume: getResume() });
          setAssist(a.id, { email });
          mark('write', 'done', `“${email.subject}”`);
        } catch (e) {
          mark('write', 'stuck', e.message);
        }
      } else mark('write', 'done', 'Already written');
    } else if (!s4.form) {
      mark('write', 'busy', 'Reading their form and drafting every answer…');
      try {
        const r = s4.read;
        const { form } = await proPost('/api/pro/form', {
          url: s4.apply?.url || app().url,
          text: '',
          listing: { title: r?.title || app().title, organization: r?.organization || '', summary: r?.eligibility?.summary || '' },
          profile: profilePayload(),
          resume: getResume(),
          email: getState().user?.email || '',
        });
        setAssist(a.id, { form });
        const you = form.fields.filter((f) => f.you && f.type !== 'file').length;
        mark('write', 'done', `${form.fields.length} fields filled${you ? `, ${you} only you can answer` : ''}${form.coverLetter ? ' · cover letter written' : ''}`);
      } catch (e) {
        mark('write', 'stuck', e.code === 'paste_needed' ? 'Their form is behind a login or won’t load. Open step 4 and paste the form’s text.' : e.message);
      }
    } else mark('write', 'done', 'Already filled in');

    // 5. Send (email) or make the packet (online form).
    const s5 = getAssist(a.id);
    if (m === 'email' && s5.email && !s5.submittedAt) {
      const to = s5.apply?.email || '';
      const file = await getResumeFile();
      const why = !sendForMe || !gmailAvailable() ? 'ready' : !validEmail(to) ? 'Add their email address in step 4, then send.' : BRACKETS.test(s5.email.body) ? 'The email has [brackets] only you can fill in. Fill them in step 4, then send.' : !file ? 'Add your résumé PDF so it can be attached, then send from step 4.' : '';
      if (why === 'ready') mark('send', 'done', 'Ready for you to check and send in step 4.');
      else if (why) mark('send', 'stuck', why);
      else {
        mark('send', 'busy', `Sending to ${to}…`);
        try {
          const sent = await sendGmail({ to, subject: s5.email.subject, body: s5.email.body, attachment: { name: file.name, type: file.type, bytes: file.bytes } });
          markSubmitted(app(), { to, subject: s5.email.subject, body: s5.email.body, via: 'gmail', threadId: sent?.threadId || '' });
          mark('send', 'done', `Sent to ${to} from your Gmail, with ${file.name} attached.`);
        } catch (e) {
          mark('send', 'stuck', `${e.message} You can send it from step 4.`);
        }
      }
    } else if (m !== 'email') {
      setAssist(a.id, { packetAt: new Date().toISOString() });
      mark('send', 'done', 'Your packet is ready to download below.');
    } else if (s5.submittedAt) mark('send', 'done', 'Already sent.');
    else mark('send', 'stuck', 'Write the email first (step 3).');

    // 6. Follow-up.
    const s6 = getAssist(a.id);
    mark('follow', s6.submittedAt ? 'done' : 'waiting', s6.submittedAt ? `Reminder set for ${shortDate((app().deadline || '') + 'T12:00:00')}.` : m === 'email' ? 'Set as soon as it’s sent.' : 'Press “I submitted it” after you submit, and the reminder is set.');
    setAssist(a.id, { autoAt: new Date().toISOString() });
  } finally {
    job.active = false;
    rerender();
  }
}

// ---- The panel ------------------------------------------------------------------------------

/** The Apply with AI panel at the top of a Pro student's application. */
export function applyPanel(a, s, ctx) {
  const box = el('section', null, 'ai-apply');
  const job = runs.get(a.id);
  const head = el('div', null, 'ai-apply-head');
  const title = el('div');
  const h = el('h2');
  h.append(icon('sparkle'), el('span', 'Apply with AI'));
  title.append(h);
  head.append(title);
  box.append(head);

  const sendKey = `fieldwork-ai-send:${a.id}`;
  let sendForMe = true;
  try {
    sendForMe = localStorage.getItem(sendKey) !== 'no';
  } catch {
    /* storage blocked */
  }
  const plan = planFor(a, s, { sendForMe });
  const ran = !!s.autoAt || !!job;

  if (!ran) title.append(el('p', 'Internium does the whole application for you. Check what it will do, add anything it’s missing, and press Start.', 'fine'));
  else title.append(el('p', job?.active ? 'Working on it. You can leave this page open and watch, or come back in a minute.' : s.submittedAt ? `Applied ${shortDate(s.submittedAt)}. Nice work.` : 'Your application is ready. Check it below, then submit.', 'fine'));

  const list = el('ol', null, 'ai-plan');
  for (const t of plan) {
    const st = job?.tasks[t.key];
    const state = st?.state || (t.done ? 'done' : 'todo');
    const li = el('li', null, `ai-task ${state}`);
    const dot = el('span', null, 'ai-dot');
    if (state === 'done') dot.append(icon('check'));
    const text = el('div', null, 'ai-task-text');
    const top = el('div', null, 'ai-task-top');
    top.append(el('strong', t.label));
    if (!ran && t.credits) top.append(el('span', `${t.credits} credits`, 'cost-chip'));
    text.append(top, el('p', st?.note || t.detail, `fine ${state === 'stuck' ? 'ai-stuck' : ''}`));
    li.append(dot, text);
    list.append(li);
  }
  box.append(list);

  if (job?.active) return box;

  const repaint = () => ctx.rerender();
  if (!ran) {
    const total = plan.reduce((n, t) => n + t.credits, 0);
    const left = creditsLeft();
    const needs = missing(a, s, sendForMe);
    if (needs.length) {
      const before = el('div', null, 'ai-before');
      before.append(el('h3', 'Before you start'));
      for (const n of needs) {
        if (n.key === 'profile') before.append(askProfile(n.fields, repaint));
        if (n.key === 'resume') before.append(askResume(repaint));
        if (n.key === 'listing') before.append(askListing(a, repaint));
        if (n.key === 'file') {
          const f = el('div', null, 'ai-need');
          f.append(el('h4', 'Your résumé PDF (to attach to the email)'), resumeFileCard({ onSaved: repaint }));
          before.append(f);
          getResumeFile().then((file) => file && f.remove());
        }
      }
      box.append(before);
    }
    const options = el('div', null, 'ai-options');
    if (gmailAvailable() && method(s) !== 'online') {
      const l = el('label', null, 'check');
      const c = Object.assign(el('input'), { type: 'checkbox', checked: sendForMe });
      c.addEventListener('change', () => {
        try {
          localStorage.setItem(sendKey, c.checked ? 'yes' : 'no');
        } catch {
          /* storage blocked */
        }
        repaint();
      });
      l.append(c, el('span', 'If they take applications by email, send it from my Gmail when it’s ready'));
      options.append(l, el('p', 'Google asks you once to let Internium send email for you. Internium never reads your inbox for this.', 'fine'));
    }
    let pasted = '';
    if (!safeLink(a.url)) {
      const d = el('details', null, 'paste-toggle');
      d.append(el('summary', 'Have the listing text? Paste it instead of looking it up'));
      const t = el('textarea');
      t.rows = 4;
      t.maxLength = 40000;
      t.addEventListener('input', () => (pasted = t.value.trim()));
      d.append(t);
      options.append(d);
    }
    if (options.childElementCount) box.append(options);

    const foot = el('div', null, 'ai-foot');
    const start = el('button', null, 'button foil big');
    start.type = 'button';
    start.append(icon('sparkle'), el('span', 'Start application'));
    const blocked = needs.some((n) => n.blocking);
    const short = left !== null && total > left;
    start.disabled = blocked || short;
    foot.append(start, el('span', short ? `This needs about ${total} credits; you have ${left}.${refillText()}` : blocked ? 'Fill in what’s missing above first.' : `About ${total} credits${left !== null ? ` of your ${left.toLocaleString()}` : ''}. Takes 2–3 minutes.`, 'fine'));
    start.addEventListener('click', async () => {
      // Ask Google for permission now, while this click counts as the student's own action.
      if (sendForMe && gmailAvailable() && method(s) !== 'online') {
        try {
          await connectGmail();
        } catch (e) {
          toast(`${e.message} Internium will get the email ready for you to send.`);
          sendForMe = false;
        }
      }
      run(a, ctx, { pasted, sendForMe });
    });
    box.append(foot);
    return box;
  }

  // Done: what to do now.
  const done = el('div', null, 'ai-done');
  const row = el('div', null, 'row-actions');
  const link = s.form?.formUrl || s.apply?.url || a.url;
  if (!s.submittedAt && method(s) !== 'email' && safeLink(link)) row.append(externalLink('Open their form to submit', link, 'button'));
  const pk = el('button', null, 'button ghost');
  pk.type = 'button';
  pk.append(icon('download'), el('span', 'Download application packet'));
  pk.addEventListener('click', () => downloadDocx(packetText(getState().applications.find((x) => x.id === a.id) || a, ctx.getAssist(a.id)), fileName(a, 'Application')));
  row.append(pk);
  if (s.tailored) {
    const rs = el('button', null, 'button ghost');
    rs.type = 'button';
    rs.append(icon('download'), el('span', 'Tailored résumé (Word)'));
    rs.addEventListener('click', () => downloadDocx(s.tailored, fileName(a, 'Resume')));
    row.append(rs);
  }
  done.append(row);
  if (!s.submittedAt) done.append(el('p', method(s) === 'email' ? 'Check the email in step 4 below, then send it.' : 'Internium can’t press Submit on another site for you. Open their form, paste the answers from the packet (or from step 4 below), upload your résumé, and submit. Then press “I submitted it”.', 'fine'));
  const again = el('button', 'Run it again', 'link-button');
  again.type = 'button';
  again.addEventListener('click', () => {
    ctx.setAssist(a.id, { autoAt: null });
    runs.delete(a.id);
    repaint();
  });
  done.append(again);
  box.append(done);
  return box;
}
