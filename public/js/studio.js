// AI Studio: Local Scout, coach chat, résumé and essay review, application
// builder, interview practice and recommendation letters. Every result is rendered as
// text (never HTML), and each tool keeps its state while you move around.
import { inApp } from './platform.js';
import { checkProgress, checkView, forgetCheck, lastCheck, runCheck } from './resume-result.js';
import { $, el, toast, richText, scoreRing, copyText, celebrate, daysUntil, shortDate, externalLink, safeLink, fillStateSelect } from './ui.js';
import { getState, getResume, setResume, track, updateApplication, schoolTrack, schoolEmployer, logActivity } from './store.js';
import { signInDialog } from './profile.js';
import { startApplying, workspaceHref, seedAssist } from './workspace.js';
import { saveResumeFile } from './resume-file.js';
import { icon } from './icons.js';
import { voiceButton, voiceAvailable, openTalk, unlockAudio } from './voice.js';
import { buildConnect, connectHandoff } from './connect.js';
import { opportunityCard } from './cards.js';
import { ensurePro, proPost, proStream, profilePayload, workspacePayload, proStatus, isPro, aiAvailable, previewCodeDialog, creditsLeft, creditCost, refreshStatus, planLabel, freeConnect } from './pro.js';
import { glyph, hydrateGlyphs, playOnView, heroArt } from './studio-glyphs.js';
import { openOfferSheet } from './offer-sheet.js';
import { moment } from './moments.js';

const TOOLS = {
  local: { title: 'Local Scout', blurb: 'Searches employers’ own sites in your city, opens every posting to check it’s still open, and ranks what fits you. Plus local places worth emailing directly.', icon: 'target', tone: 'sky', action: 'scout', build: buildScout, ownHead: true, onShow: scoutHandoff },
  coach: { title: 'Coach', blurb: 'Ask anything about finding research or internships. Your coach knows your profile, your list and your dates.', icon: 'chat', tone: 'lilac', action: 'chat', build: buildCoach },
  connect: { title: 'Connect', blurb: 'Tell us who you want to meet. We find real professors and researchers working on it, show why each one fits you and how to reach them, and write your first message for email and LinkedIn.', icon: 'people', tone: 'mint', action: 'connect', build: buildConnect, ownHead: true, onShow: connectHandoff },
  resume: { title: 'Résumé review', blurb: 'A score, line-by-line fixes you can apply in one click, and tailoring for a specific listing.', icon: 'file', tone: 'sun', action: 'review', build: buildResume },
  essay: { title: 'Essay review', blurb: 'Feedback and edits for personal statements and short answers, in your own voice.', icon: 'pen', tone: 'violet', action: 'review', build: buildEssay },
  application: { title: 'Application builder', blurb: 'Give it a listing. Get eligibility, the deadline, a checklist and drafted answers.', icon: 'checklist', tone: 'mint', action: 'application', build: buildApplication, onShow: applicationHandoff },
  interview: { title: 'Interview practice', blurb: 'Five questions an interviewer for your role would really ask, with feedback on every answer.', icon: 'mic', tone: 'coral', action: 'interview', build: buildInterview },
  letter: { title: 'Recommendation letters', blurb: 'A respectful request email and a brag sheet that makes the letter easy to write.', icon: 'mail', tone: 'sky', action: 'letter', build: buildLetter },
};
const built = new Map();

// ---- Shell -----------------------------------------------------------------------

// Tools a free student can open and use: Local Scout and Connect have free searches, Résumé review runs the free check.
const FREE_TOOLS = new Set(['local', 'connect', 'resume', 'outreach']);
const GLYPHS = { local: 'radar', coach: 'coach', connect: 'connect', resume: 'resume', essay: 'essay', application: 'application', interview: 'interview', letter: 'letter' };
const locked = (tool) => aiAvailable() && !isPro() && !FREE_TOOLS.has(tool);

function gauge(left, cap, label) {
  const g = el('div', null, 'ds-gauge gold st-gauge');
  const track = el('div', null, 'ds-gauge-track');
  const fill = el('span');
  fill.style.setProperty('--p', String(Math.max(0, Math.min(100, Math.round((left / Math.max(1, cap)) * 100)))));
  track.append(fill);
  track.setAttribute('role', 'img');
  track.setAttribute('aria-label', label);
  g.append(track, el('span', label, 'ds-gauge-label'));
  return g;
}

function paintPlanBar() {
  const bar = $('studio-plan');
  bar.replaceChildren();
  bar.dataset.state = !aiAvailable() ? 'off' : isPro() ? 'pro' : 'free';
  if (!aiAvailable()) {
    bar.append(el('p', 'AI tools are switching on soon. Search, saving and tracking work now.', 'st-plan-line'));
    return;
  }
  if (isPro()) {
    const s = proStatus();
    const seal = el('span', null, 'ds-seal st-plan-seal');
    seal.setAttribute('aria-hidden', 'true');
    const text = el('div', null, 'st-plan-text');
    text.append(el('strong', s.plan === 'preview' ? 'Pro preview is on' : `${planLabel()} is on`));
    const left = creditsLeft();
    const cap = Number(s.remaining?.cap) || 0;
    if (left !== null && cap) {
      const when = s.pilot ? ' in the pilot' : s.trial ? ' in your free trial' : s.pass ? ' this week' : ' this month';
      const big = el('p', null, 'st-credits');
      big.append(el('span', left.toLocaleString(), 'st-credits-n ds-num'), el('span', `of ${cap.toLocaleString()} AI credits left${when}`, 'st-credits-of'));
      text.append(big, gauge(left, cap, `${left.toLocaleString()} of ${cap.toLocaleString()} credits left${when}`));
    }
    bar.append(seal, text);
    return;
  }
  const line = el('p', null, 'st-plan-line');
  line.append(el('strong', 'You’re on Free.'), document.createTextNode(' Résumé checks, Local Scout and Connect have free uses. The other tools are Pro.'));
  bar.append(line);
  if (inApp()) return; // the app sells nothing; Pro bought on the website works after signing in
  const row = el('div', null, 'st-plan-actions');
  const get = el('a', 'See what Pro includes', 'link-button');
  get.href = '#plans';
  const code = el('button', 'I have a preview code', 'link-button quiet-link');
  code.type = 'button';
  code.addEventListener('click', previewCodeDialog);
  row.append(get, code);
  bar.append(row);
}

/** Each instrument says what it costs you: free uses, a seal for Pro, or the credits one use takes. */
function paintTiles() {
  const home = $('studio-home');
  hydrateGlyphs(home);
  for (const tile of home.querySelectorAll('.st-tile')) {
    const tool = tile.dataset.tool;
    const meta = tile.querySelector('.st-tile-meta');
    const lock = locked(tool);
    tile.toggleAttribute('data-locked', lock);
    meta.replaceChildren();
    if (!aiAvailable()) continue;
    if (lock) {
      const seal = el('span', null, 'ds-seal s-24');
      seal.setAttribute('aria-hidden', 'true');
      meta.append(seal, el('span', 'Pro', 'st-meta-word'));
    } else if (!isPro()) {
      const text = tool === 'local' ? freeScoutBadge() : tool === 'connect' ? connectBadge() : tool === 'resume' ? 'Free check' : '';
      if (text) meta.append(el('em', text, 'free-badge'));
    } else {
      const cost = creditCost(TOOLS[tool]?.action);
      if (cost) meta.append(el('span', `${cost} credits a use`, 'st-meta-cost ds-num'));
    }
  }
}
const connectBadge = () => {
  const f = freeConnect();
  return f ? `${f.left} of ${f.of} free searches left` : '2 free searches a month';
};

// A locked instrument still opens: first the honest offer, then (if they'd rather look first) the tool itself.
let homeWired = false;
function wireHome() {
  if (homeWired) return;
  homeWired = true;
  const home = $('studio-home');
  home.addEventListener('click', (e) => {
    const tile = e.target.closest('.st-tile[data-locked]');
    if (!tile || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const tool = tile.dataset.tool;
    moment('tool', { from: tool });
    openOfferSheet({ from: 'tool', prefer: 'trial' }).then((choice) => {
      if (choice === 'dismissed') location.hash = tile.getAttribute('href');
    });
  });
  playOnView(home);
}

function remainingChip(action) {
  const left = creditsLeft();
  if (left === null) return null;
  const cost = creditCost(action);
  return el('span', `${left.toLocaleString()} credits left${cost ? ` · one use takes ${cost}` : ''}`, 'left-chip ds-num');
}

let currentTool = null;
// Credits change after every use; keep the open tool's counter current.
window.addEventListener('fieldwork:plan', () => {
  const b = currentTool && built.get(currentTool);
  if (b) b.chipSlot.replaceChildren(...[remainingChip(b.action)].filter(Boolean));
  if (!currentTool && $('studio-home') && !$('studio-home').hidden) {
    paintPlanBar();
    paintTiles();
  }
});

export function showStudio(sub) {
  currentTool = TOOLS[sub] ? sub : null;
  paintPlanBar();
  const home = $('studio-home');
  const tool = $('studio-tool');
  const meta = TOOLS[sub];
  if (!meta) {
    home.hidden = false;
    tool.hidden = true;
    paintTiles();
    wireHome();
    return;
  }
  home.hidden = true;
  tool.hidden = false;
  if (!built.has(sub)) {
    const wrap = el('div', null, `tool tool-${sub}`);
    const head = el('header', null, 'tool-head st-tool-head');
    const back = el('a', 'AI Studio', 'back-link');
    back.href = '#ai';
    back.prepend(icon('arrow', 'icon flip'));
    const title = el('div', null, 'tool-title');
    const h = el('h1', meta.title);
    title.append(glyph(GLYPHS[sub] || 'resume', 'st-glyph-head'), h);
    const chipSlot = el('div', null, 'chip-slot');
    head.append(back, title, el('p', meta.blurb, 'tool-blurb'), chipSlot);
    // Connect and Local Scout have their own header with the search inside it.
    if (meta.ownHead) wrap.append(meta.build({ chipSlot }));
    else wrap.append(head, meta.build());
    built.set(sub, { wrap, chipSlot, action: meta.action });
  }
  const b = built.get(sub);
  b.chipSlot.replaceChildren(...[remainingChip(b.action)].filter(Boolean));
  tool.replaceChildren(b.wrap);
  meta.onShow?.();
}

// ---- Small builders ------------------------------------------------------------------

function field(label, control, hint) {
  const l = el('label', null, 'field');
  l.append(el('span', label, 'field-label'), control);
  if (hint) l.append(el('span', hint, 'fine'));
  return l;
}
function input(attrs = {}) {
  const i = el('input');
  Object.assign(i, attrs);
  return i;
}
function area(attrs = {}) {
  const t = el('textarea');
  Object.assign(t, attrs);
  return t;
}
function button(text, iconName, className = 'button') {
  const b = el('button', null, className);
  b.type = 'button';
  if (iconName) b.append(icon(iconName));
  b.append(el('span', text));
  return b;
}
async function busy(btn, text, fn) {
  const label = btn.querySelector('span:last-child');
  const old = label.textContent;
  btn.disabled = true;
  btn.classList.add('is-busy');
  label.textContent = text;
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-busy');
    label.textContent = old;
  }
}
function errorBox(message) {
  const box = el('div', null, 'error-box');
  box.append(icon('x'), el('span', message));
  return box;
}
function section(title, iconName, ...children) {
  const s = el('section', null, 'result-section');
  const h = el('h3');
  if (iconName) h.append(icon(iconName));
  h.append(el('span', title));
  s.append(h, ...children);
  return s;
}
function bulletList(items, className = '') {
  const ul = el('ul', null, `nice-list ${className}`);
  for (const t of items) ul.append(el('li', t));
  return ul;
}
const words = (s) => (String(s).trim().match(/\S+/g) || []).length;
function wordCounter(textarea, limitInput) {
  const c = el('span', '0 words', 'word-count');
  const update = () => {
    const n = words(textarea.value);
    const limit = Number(limitInput?.value) || 0;
    c.textContent = limit ? `${n} / ${limit} words` : `${n} words`;
    c.classList.toggle('over', !!limit && n > limit);
  };
  textarea.addEventListener('input', update);
  limitInput?.addEventListener('input', update);
  update();
  return Object.assign(c, { update });
}
function loadingCard(text) {
  const c = el('div', null, 'loading-card');
  c.append(el('span', null, 'dots'), el('p', text));
  return c;
}
function targets() {
  const { saved, applications } = getState();
  const seen = new Set();
  const out = [];
  for (const a of applications) if (!seen.has(a.id)) seen.add(a.id), out.push({ id: a.id, title: a.title, url: a.url || '' });
  for (const s of saved) if (!seen.has(s.id)) seen.add(s.id), out.push({ id: s.id, title: s.title, url: s.url || '', snippet: s.snippet || '' });
  return out;
}
function targetSelect(placeholder) {
  const sel = el('select');
  sel.append(Object.assign(el('option', placeholder), { value: '' }));
  for (const t of targets()) sel.append(Object.assign(el('option', t.title.slice(0, 90)), { value: t.id }));
  return sel;
}
const findTarget = (id) => targets().find((t) => t.id === id);
const query = (params) =>
  Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
function mailButtons(getTo, getSubject, getBody) {
  const row = el('div', null, 'row-actions');
  const g = button('Open in Gmail', 'mail', 'button');
  g.addEventListener('click', () => window.open(`https://mail.google.com/mail/?${query({ view: 'cm', fs: '1', to: getTo(), su: getSubject(), body: getBody() })}`, '_blank', 'noopener'));
  const o = button('Open in Outlook', null, 'button ghost');
  o.addEventListener('click', () => window.open(`https://outlook.office.com/mail/deeplink/compose?${query({ to: getTo(), subject: getSubject(), body: getBody() })}`, '_blank', 'noopener'));
  const c = button('Copy', 'copy', 'button ghost');
  c.addEventListener('click', () => copyText(`Subject: ${getSubject()}\n\n${getBody()}`));
  row.append(g, o, c);
  return row;
}

// ---- Coach --------------------------------------------------------------------------

const COACH_KEY = 'fieldwork-coach';
const loadChat = () => {
  try {
    const v = JSON.parse(localStorage.getItem(COACH_KEY));
    return Array.isArray(v) ? v.filter((m) => m && typeof m.content === 'string').slice(-40) : [];
  } catch {
    return [];
  }
};
const saveChat = (msgs) => {
  try {
    localStorage.setItem(COACH_KEY, JSON.stringify(msgs.slice(-40)));
  } catch {
    /* storage full or blocked */
  }
};

function buildCoach() {
  const wrap = el('div', null, 'coach');
  const log = el('div', null, 'chat-log');
  log.setAttribute('aria-live', 'polite');
  const messages = loadChat();
  const SUGGEST = [
    'Make me a plan for finding a summer research position',
    'Which of my saved opportunities fits me best, and why?',
    'How do I ask a professor if I can join their lab?',
    'I have no research experience. Where do I start?',
  ];

  const bubble = (m) => {
    const b = el('div', null, `bubble ${m.role}`);
    if (m.role === 'assistant') b.append(richText(m.content));
    else b.textContent = m.content;
    return b;
  };
  const render = () => {
    log.replaceChildren();
    if (!messages.length) {
      const hello = el('div', null, 'coach-empty');
      hello.append(icon('sparkle', 'icon big-icon'), el('h3', 'What can I help with?'), el('p', 'Pick a question, ask your own, or just talk.'));
      if (voiceAvailable()) hello.append(talkButton('Talk with your coach', 'button talk-start'));
      const chips = el('div', null, 'suggestions');
      for (const s of SUGGEST) {
        const c = el('button', s, 'suggestion');
        c.type = 'button';
        c.addEventListener('click', () => send(s));
        chips.append(c);
      }
      hello.append(chips);
      log.append(hello);
    }
    for (const m of messages) log.append(bubble(m));
    log.scrollTop = log.scrollHeight;
  };

  const form = el('form', null, 'chat-form');
  const box = area({ rows: 1, placeholder: 'Ask your coach…', maxLength: 3000 });
  box.setAttribute('aria-label', 'Message');
  const sendBtn = button('Send', 'send', 'button send');
  sendBtn.type = 'submit';
  const fresh = button('New chat', 'refresh', 'link-button');
  fresh.addEventListener('click', () => {
    messages.length = 0;
    saveChat(messages);
    render();
  });
  const talk = talkButton('Talk', 'voice-button talk-button');
  const paintTalk = () => (talk.hidden = !voiceAvailable());
  window.addEventListener('fieldwork:voice-config', () => {
    paintTalk();
    render();
  });
  paintTalk();
  form.append(box, talk, sendBtn);
  box.addEventListener('input', () => {
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 180)}px`;
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  let sending = false;
  // The chat came from another device.
  window.addEventListener('fieldwork:synced', (e) => {
    if (sending || !e.detail.includes('coach')) return;
    messages.splice(0, messages.length, ...loadChat());
    render();
  });
  /** One turn with the coach: adds both messages to the chat and resolves with the answer. */
  async function ask(text, voice = false) {
    sending = true;
    sendBtn.disabled = true;
    messages.push({ role: 'user', content: text });
    render();
    const live = el('div', null, 'bubble assistant typing');
    live.append(el('span', null, 'dots'));
    log.append(live);
    log.scrollTop = log.scrollHeight;
    let acc = '';
    try {
      await proStream(
        '/api/pro/coach',
        { messages: messages.slice(-12), profile: profilePayload(), resume: getResume(), workspace: workspacePayload(), voice },
        (t) => {
          acc += t;
          live.classList.remove('typing');
          live.replaceChildren(richText(acc));
          log.scrollTop = log.scrollHeight;
        },
      );
      messages.push({ role: 'assistant', content: acc || '…' });
      saveChat(messages);
      render();
      return acc;
    } catch (e) {
      live.remove();
      messages.pop();
      render();
      throw e;
    } finally {
      sending = false;
      sendBtn.disabled = false;
    }
  }
  async function send(text) {
    text = text.trim();
    if (!text || sending) return;
    if (!(await ensurePro('Ask the coach'))) return;
    box.value = '';
    box.style.height = 'auto';
    try {
      await ask(text);
    } catch (e) {
      box.value = text;
      log.append(errorBox(e.message));
    } finally {
      box.focus();
    }
  }
  // Talk: a spoken conversation with the coach. Each spoken answer also lands in the chat.
  function talkButton(text, cls) {
    const b = el('button', null, cls);
    b.type = 'button';
    b.setAttribute('aria-label', 'Talk with your coach');
    b.append(icon('mic'), el('span', text, cls.includes('voice-button') ? 'voice-button-text' : ''));
    b.addEventListener('click', async () => {
      if (sending) return;
      unlockAudio(); // during the tap, so the coach's voice can play later
      if (!(await ensurePro('Talk with the coach'))) return;
      openTalk({ returning: messages.length > 0, reply: (said) => ask(said, true) });
    });
    return b;
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    send(box.value);
  });
  const foot = el('div', null, 'chat-foot');
  foot.append(el('span', 'The coach can be wrong about programs and dates. Check anything important.', 'fine'), fresh);
  wrap.append(log, form, foot);
  render();
  return wrap;
}

// ---- Résumé review ----------------------------------------------------------------------

function fixesSection(fixes, textarea, onApply) {
  const listEl = el('div', null, 'fixes');
  fixes.forEach((f, i) => {
    const card = el('article', null, 'fix');
    const num = el('span', String(i + 1), 'fix-num');
    const body = el('div', null, 'fix-body');
    if (f.original) {
      const before = el('p', null, 'before');
      before.append(el('small', 'Before'), document.createTextNode(f.original));
      body.append(before);
    }
    const after = el('p', null, 'after');
    after.append(el('small', f.original ? 'After' : 'Add'), document.createTextNode(f.suggestion));
    body.append(after);
    if (f.why) body.append(el('p', f.why, 'why'));
    const actions = el('div', null, 'row-actions');
    if (f.found && textarea) {
      const apply = button('Apply fix', 'check', 'button small');
      apply.addEventListener('click', () => {
        if (!textarea.value.includes(f.original)) {
          toast('That line changed since the review. Copy the fix instead.');
          return;
        }
        textarea.value = textarea.value.replace(f.original, f.suggestion);
        textarea.dispatchEvent(new Event('input'));
        card.classList.add('applied');
        apply.disabled = true;
        apply.querySelector('span:last-child').textContent = 'Applied';
        onApply?.();
      });
      actions.append(apply);
    }
    const copy = button('Copy', 'copy', 'button small ghost');
    copy.addEventListener('click', () => copyText(f.suggestion));
    actions.append(copy);
    body.append(actions);
    card.append(num, body);
    listEl.append(card);
  });
  return listEl;
}

function reviewHeader(r, kind) {
  const head = el('div', null, 'review-head');
  const text = el('div');
  text.append(el('p', kind === 'resume' ? 'Résumé score' : 'Essay score', 'eyebrow-line'), el('h2', r.headline || 'Here’s your review'));
  if (r.strengths.length) {
    const chips = el('div', null, 'chip-row');
    for (const s of r.strengths) chips.append(el('span', s, 'good-chip'));
    text.append(chips);
  }
  head.append(scoreRing(r.score), text);
  return head;
}

function buildResume() {
  const wrap = el('div', null, 'tool-body two-col');
  const left = el('div', null, 'tool-form card-surface');
  const text = area({ rows: 16, maxLength: 12000, placeholder: 'Paste your résumé here, or upload a file.' });
  text.value = getResume();
  const saveNote = el('span', '', 'fine');
  text.addEventListener('input', () => (saveNote.textContent = 'Not saved yet.'));
  const file = input({ type: 'file', accept: '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain' });
  file.hidden = true;
  const drop = el('div', null, 'drop-zone');
  drop.append(icon('upload', 'icon big-icon'), el('strong', 'Upload your résumé'), el('span', 'PDF, Word (.docx) or text, up to 4 MB. Or drop it here.', 'fine'));
  drop.tabIndex = 0;
  drop.setAttribute('role', 'button');
  const importFile = async (f) => {
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) return toast('That file is over 4 MB.');
    // Keep the file itself for attaching to applications, even on Free.
    if (/\.(pdf|docx?)$/i.test(f.name)) await saveResumeFile(f).catch(() => {});
    if (freeCheck()) return freeRun({ file: f });
    if (!(await ensurePro('Upload your résumé'))) return;
    drop.classList.add('is-busy');
    drop.querySelector('strong').textContent = `Reading ${f.name}…`;
    try {
      const data = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(',')[1] || '');
        r.onerror = () => rej(new Error('Couldn’t read that file.'));
        r.readAsDataURL(f);
      });
      const { text: t } = await proPost('/api/pro/resume-import', { name: f.name, data });
      text.value = t;
      setResume(t);
      saveNote.textContent = 'Imported and saved to your profile.';
      toast('Résumé imported. Check it over, then review it.');
    } catch (e) {
      toast(e.message);
    } finally {
      drop.classList.remove('is-busy');
      drop.querySelector('strong').textContent = 'Upload your résumé';
      file.value = '';
    }
  };
  drop.addEventListener('click', () => file.click());
  drop.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), file.click()));
  file.addEventListener('change', () => importFile(file.files[0]));
  drop.addEventListener('dragover', (e) => (e.preventDefault(), drop.classList.add('over')));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    importFile(e.dataTransfer.files[0]);
  });
  const saveBtn = button('Save as my résumé', 'check', 'link-button');
  saveBtn.addEventListener('click', () => {
    setResume(text.value);
    saveNote.textContent = 'Saved to your profile.';
  });
  const target = targetSelect('No specific listing');
  const pasted = area({ rows: 4, maxLength: 6000, placeholder: 'Or paste a job or program description to tailor for' });
  const go = button('Review my résumé', 'sparkle', 'button big');
  const saveRow = el('div', null, 'row-actions');
  saveRow.append(saveBtn, saveNote);
  left.append(drop, file, field('Résumé text', text), saveRow, field('Tailor it for (optional)', target), pasted, go);

  const right = el('div', null, 'tool-result ds-paper ds-lamp');
  right.append(emptyResult('file', 'Your review shows up here', 'You’ll get a score, what already works, and fixes you can apply with one click.'));
  const showReview = (review) => {
    const nodes = [reviewHeader(review, 'resume')];
    if (review.fixes.length)
      nodes.push(section('Fixes', 'pen', fixesSection(review.fixes, text, () => (saveNote.textContent = 'Changed. Save when you’re happy.'))));
    if (review.missing.length) nodes.push(section('Worth adding', 'plus', bulletList(review.missing, 'sun')));
    if (review.tailoring.length) nodes.push(section('Tailoring for this listing', 'target', bulletList(review.tailoring, 'sky')));
    right.replaceChildren(...nodes);
    if (review.score >= 90) celebrate();
  };
  // Free: a real check with the first fixes open (lib/resume-check.mjs). The phone app sells nothing, so it keeps the plain note.
  const freeCheck = () => aiAvailable() && !isPro() && !inApp();
  const freeRun = async (input) => {
    const t = findTarget(target.value);
    const progress = checkProgress();
    right.replaceChildren(progress.node);
    right.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await busy(go, 'Checking…', async () => {
      try {
        const data = await runCheck({ ...input, target: [t?.title, pasted.value.trim()].filter(Boolean).join('. ').slice(0, 300) });
        if (!text.value.trim()) text.value = data.text;
        right.replaceChildren(checkView(data.check, { offer: proStatus().trialOffer ? 'trial' : 'pro', base: '', week: true }));
        moment('result', { from: 'studio' });
      } catch (e) {
        right.replaceChildren(errorBox(e.message));
      } finally {
        progress.stop();
      }
    });
    file.value = '';
  };
  // A free check is waiting and Pro is on: open all of it, no credits. The plan can arrive after this
  // page is drawn (just back from checkout), so listen for it. The check stays on this device, so it
  // opens again after a refresh or a lost connection.
  let opened = false;
  const openWaiting = async () => {
    const waiting = lastCheck();
    if (opened || !waiting || !isPro() || inApp()) return;
    opened = true;
    right.replaceChildren(loadingCard('Opening your résumé fixes.'));
    try {
      const { review } = await proPost('/api/resume-check/open', { sealed: waiting.sealed });
      text.value = waiting.text || text.value;
      showReview(review);
    } catch (e) {
      if (e.code === 'check_old') {
        forgetCheck();
        return right.replaceChildren(errorBox(e.message));
      }
      opened = false;
      const again = button('Try again', 'refresh', 'button small');
      again.addEventListener('click', openWaiting);
      right.replaceChildren(errorBox('Your résumé fixes didn’t open. They’re still saved here.'), again);
    }
  };
  const onPlan = () => (wrap.isConnected ? openWaiting() : window.removeEventListener('fieldwork:plan', onPlan));
  window.addEventListener('fieldwork:plan', onPlan);
  openWaiting();
  go.addEventListener('click', async () => {
    if (text.value.trim().length < 80) return toast('Add your résumé first: paste it or upload a file.');
    if (freeCheck()) return freeRun({ text: text.value });
    if (!(await ensurePro('Review my résumé'))) return;
    const t = findTarget(target.value);
    const targetText = [t ? `${t.title}\n${t.snippet || ''}\n${t.url}` : '', pasted.value.trim()].filter(Boolean).join('\n\n');
    right.replaceChildren(loadingCard('Reading your résumé like a recruiter would. This takes about 30 seconds.'));
    await busy(go, 'Reviewing…', async () => {
      try {
        const { review } = await proPost('/api/pro/review', { kind: 'resume', text: text.value, target: targetText, profile: profilePayload() });
        forgetCheck(); // this newer review replaces the free check
        showReview(review);
      } catch (e) {
        right.replaceChildren(errorBox(e.message));
      }
    });
  });
  wrap.append(left, right);
  return wrap;
}

function emptyResult(iconName, title, text) {
  const e = el('div', null, 'empty-result');
  e.append(icon(iconName, 'icon big-icon'), el('h3', title), el('p', text));
  return e;
}

// ---- Essay review -------------------------------------------------------------------------

const HANDOFF = 'fieldwork-essay-handoff';

function buildEssay() {
  const wrap = el('div', null, 'tool-body two-col');
  const left = el('div', null, 'tool-form card-surface');
  const prompt = area({ rows: 3, maxLength: 2000, placeholder: 'e.g. Describe a research question you’d like to explore and why.' });
  const limit = input({ type: 'number', min: 50, max: 2000, placeholder: 'e.g. 500' });
  const essay = area({ rows: 16, maxLength: 15000, placeholder: 'Paste your draft here.' });
  const counter = wordCounter(essay, limit);
  const go = button('Review my essay', 'sparkle', 'button big');
  const limitRow = el('div', null, 'inline-fields');
  limitRow.append(field('Word limit (optional)', limit));
  const essayField = field('Your draft', essay);
  essayField.append(counter);
  left.append(field('The prompt', prompt), limitRow, essayField, go);

  // Drafts handed over from the application builder.
  const takeHandoff = () => {
    try {
      const h = JSON.parse(sessionStorage.getItem(HANDOFF) || 'null');
      if (!h) return;
      sessionStorage.removeItem(HANDOFF);
      prompt.value = h.prompt || '';
      essay.value = h.draft || '';
      counter.update();
    } catch {
      /* ignore */
    }
  };
  takeHandoff();
  window.addEventListener('hashchange', () => location.hash === '#ai/essay' && takeHandoff());

  const right = el('div', null, 'tool-result ds-paper ds-lamp');
  right.append(emptyResult('pen', 'Your feedback shows up here', 'A score, what’s working, precise edits, and a revised version that keeps your voice.'));
  go.addEventListener('click', async () => {
    if (essay.value.trim().length < 80) return toast('Paste your draft first.');
    if (!(await ensurePro('Review my essay'))) return;
    right.replaceChildren(loadingCard('Reading your essay closely. This takes about 30 seconds.'));
    await busy(go, 'Reviewing…', async () => {
      try {
        const p = [prompt.value.trim(), limit.value ? `Word limit: ${limit.value}` : ''].filter(Boolean).join('\n');
        const { review } = await proPost('/api/pro/review', { kind: 'essay', text: essay.value, prompt: p, profile: profilePayload() });
        const nodes = [reviewHeader(review, 'essay')];
        if (review.fixes.length) nodes.push(section('Edits', 'pen', fixesSection(review.fixes, essay)));
        if (review.missing.length) nodes.push(section('What’s missing', 'plus', bulletList(review.missing, 'sun')));
        if (review.revised) {
          const rev = el('div', null, 'revised');
          rev.append(el('p', `${words(review.revised)} words`, 'word-count'), el('div', review.revised, 'revised-text'));
          const actions = el('div', null, 'row-actions');
          const use = button('Use this version', 'check', 'button small');
          use.addEventListener('click', () => {
            essay.value = review.revised;
            counter.update();
            toast('Draft replaced. Make it yours before you submit.');
          });
          const copy = button('Copy', 'copy', 'button small ghost');
          copy.addEventListener('click', () => copyText(review.revised));
          actions.append(use, copy);
          rev.append(actions);
          nodes.push(section('A revised version', 'sparkle', rev));
        }
        right.replaceChildren(...nodes);
        if (review.score >= 90) celebrate();
      } catch (e) {
        right.replaceChildren(errorBox(e.message));
      }
    });
  });
  wrap.append(left, right);
  return wrap;
}

// ---- Application builder ---------------------------------------------------------------------

const CHECKS_KEY = 'fieldwork-app-checks';
const loadChecks = () => {
  try {
    return JSON.parse(localStorage.getItem(CHECKS_KEY)) || {};
  } catch {
    return {};
  }
};

const APP_HANDOFF = 'fieldwork-app-handoff';
let appLink = null;
let showBuilderTab = null;
/** Open the application builder on a listing from somewhere else in the app. */
export function openApplicationFor(url) {
  try {
    sessionStorage.setItem(APP_HANDOFF, url);
  } catch {
    /* storage blocked */
  }
  location.hash = '#ai/application';
}
function applicationHandoff() {
  let url = '';
  try {
    url = sessionStorage.getItem(APP_HANDOFF) || '';
    sessionStorage.removeItem(APP_HANDOFF);
  } catch {
    /* storage blocked */
  }
  if (url && appLink) {
    showBuilderTab?.('other');
    appLink.value = url;
    appLink.focus();
    toast('Listing added. Press “Build my application” when you’re ready.');
  }
}

const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/**
 * The builder. From your list: one tap builds it, and Internium finds the listing's link and
 * form by itself. Something else: a link, the pasted listing, or just its name.
 */
function buildApplication() {
  const wrap = el('div', null, 'tool-body stack-col');
  const form = el('div', null, 'tool-form card-surface app-form');
  const out = el('div', null, 'tool-result ds-paper ds-lamp');
  out.append(emptyResult('checklist', 'Your application plan shows up here', 'Pick something from your list and Internium finds the listing, checks it against your profile, and drafts every answer.'));

  const run = async ({ url = '', title = '', text = '', id = '' }, trigger) => {
    if (!(await ensurePro('Build an application'))) return;
    out.replaceChildren(loadingCard(safeLink(url) || text ? 'Reading the listing and preparing everything. This takes up to a minute.' : `Finding “${title.slice(0, 80)}” on the web and reading it. This takes up to a minute.`));
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    await busy(trigger, 'Building…', async () => {
      try {
        const res = await proPost('/api/pro/application', { url: safeLink(url) ? url : '', title, text, profile: profilePayload(), resume: getResume() });
        const link = res.found || url;
        // Found the link for something already in Applications: keep it there too.
        if (res.found && id && getState().applications.some((a) => a.id === id && !a.url)) updateApplication(id, { url: res.found });
        out.replaceChildren(...renderApplication(res.application, link, { id, title }));
      } catch (e) {
        out.replaceChildren(errorBox(e.message));
      }
    });
  };

  const tabs = el('div', null, 'segmented builder-tabs');
  const listBox = el('div', null, 'builder-list');
  const otherBox = el('div', null, 'builder-other');
  const show = (which) => {
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.tab === which));
    listBox.hidden = which !== 'list';
    otherBox.hidden = which !== 'other';
  };
  showBuilderTab = show;
  for (const [key, label] of [
    ['list', 'From your list'],
    ['other', 'Something else'],
  ]) {
    const b = el('button', label, 'seg');
    b.type = 'button';
    b.dataset.tab = key;
    b.addEventListener('click', () => show(key));
    tabs.append(b);
  }

  // Your list: applications first, then saved items. One tap builds.
  const items = targets();
  if (!items.length) {
    listBox.append(el('p', 'Nothing saved yet. Save opportunities from Discover or Local Scout, or use “Something else” for a listing you found yourself.', 'fine'));
  } else {
    const filter = input({ type: 'search', placeholder: 'Filter your list' });
    filter.setAttribute('aria-label', 'Filter your list');
    const ul = el('ul', null, 'builder-items');
    const rows = items.map((t) => {
      const li = el('li', null, 'builder-item');
      const text = el('div', null, 'builder-item-text');
      text.append(el('strong', t.title), el('small', t.url ? hostOf(t.url) : 'No link saved: Internium will look it up'));
      const go = button('Build', 'sparkle', 'button small');
      go.addEventListener('click', () => run({ url: t.url, title: t.title, id: t.id }, go));
      li.append(text, go);
      li.dataset.q = `${t.title} ${t.url}`.toLowerCase();
      return li;
    });
    ul.append(...rows);
    filter.addEventListener('input', () => {
      const q = filter.value.trim().toLowerCase();
      for (const li of rows) li.hidden = !!q && !li.dataset.q.includes(q);
    });
    if (items.length > 6) listBox.append(filter);
    listBox.append(ul);
  }

  // Something you found outside Internium.
  const title = input({ placeholder: 'What is it? e.g. Summer research, Smith Lab at Duke', maxLength: 200 });
  const link = input({ type: 'url', placeholder: 'https://… link to the listing' });
  appLink = link;
  const pasteToggle = el('details', null, 'paste-toggle');
  pasteToggle.append(el('summary', 'Or paste the listing text'));
  const pasted = area({ rows: 6, maxLength: 40000, placeholder: 'Copy everything on the listing page and paste it here.' });
  pasteToggle.append(pasted);
  const go = button('Build my application', 'sparkle', 'button big');
  go.addEventListener('click', () => {
    const text = pasted.value.trim();
    const url = link.value.trim();
    if (text.length < 200 && !safeLink(url) && title.value.trim().length < 6) return toast('Add a link, paste the listing, or say what it is so Internium can look it up.');
    run({ url, title: title.value.trim(), text }, go);
  });
  otherBox.append(field('Link to the listing', link), field('Or its name', title, 'No link? Internium looks it up on the web.'), pasteToggle, go);

  form.append(tabs, listBox, otherBox);
  show(items.length ? 'list' : 'other');
  wrap.append(form, out);
  return wrap;
}

function renderApplication(a, url, source = {}) {
  const key = url || a.title;
  const checks = loadChecks();
  const nodes = [];
  const head = el('div', null, 'app-head card-surface');
  const title = el('div');
  title.append(el('p', a.organization || 'Application', 'eyebrow-line'), el('h2', a.title || 'Your application'));
  const badges = el('div', null, 'chip-row');
  const v = a.eligibility.verdict;
  badges.append(el('span', v === 'likely' ? 'You likely qualify' : v === 'unlikely' ? 'You may not qualify' : 'Eligibility unclear', `verdict ${v}`));
  const d = daysUntil(a.deadline.date);
  if (a.deadline.date) badges.append(el('span', `Due ${shortDate(a.deadline.date + 'T12:00:00')}${d !== null && d >= 0 ? ` (${d} days)` : ''}`, `due-chip ${d !== null && d <= 14 ? 'hot' : ''}`));
  else badges.append(el('span', a.deadline.text || 'Deadline not stated', 'due-chip'));
  title.append(badges);
  const add = button('Add to Applications', 'plus', 'button ghost');
  add.addEventListener('click', () => {
    const id = source.id || `ab:${key}`.slice(0, 190);
    const r = track({ id, title: a.title || 'Application', url: safeLink(url) ? url : '' });
    updateApplication(id, { status: 'Preparing', deadline: a.deadline.date || '', notes: a.eligibility.summary.slice(0, 500) });
    toast(r === 'full' ? 'Applications is full.' : r === 'exists' ? 'Updated in Applications.' : 'Added to Applications.');
  });
  // The whole thing, done for them: this reading carries over, so it isn't paid for twice.
  const auto = button('Apply with AI', 'sparkle', 'button foil');
  auto.addEventListener('click', () => {
    const id = source.id || `ab:${key}`.slice(0, 190);
    const r = track({ id, title: a.title || source.title || 'Application', url: safeLink(url) ? url : '' });
    if (r === 'full') return toast('Applications is full. Remove an old one first.');
    seedAssist(id, { read: a, linksChecked: 'yes', apply: { ...(a.apply || {}), method: a.apply?.method === 'unclear' ? '' : a.apply?.method || '' } });
    const patch = { status: 'Preparing', ...(a.deadline.date ? { deadline: a.deadline.date } : {}) };
    updateApplication(id, patch);
    location.hash = workspaceHref(id);
  });
  const actions = el('div', null, 'row-actions');
  actions.append(auto, add);
  head.append(title, actions);
  nodes.push(head);

  const grid = el('div', null, 'app-grid');
  const elig = el('div');
  if (a.eligibility.summary) elig.append(el('p', a.eligibility.summary, 'lead'));
  if (a.eligibility.reasons.length) elig.append(bulletList(a.eligibility.reasons));
  for (const q of a.eligibility.quotes) elig.append(el('blockquote', q));
  if (!a.eligibility.quotes.length) elig.append(el('p', 'We couldn’t find the exact rule on the page. Check it before applying.', 'fine'));
  grid.append(section('Can you apply?', 'target', elig));

  if (a.requirements.length) {
    const ul = el('ul', null, 'check-list');
    const state = checks[key] || {};
    a.requirements.forEach((r, i) => {
      const li = el('li');
      const lab = el('label', null, 'check');
      const box = input({ type: 'checkbox', checked: !!state[i] });
      box.addEventListener('change', () => {
        const all = loadChecks();
        all[key] = { ...(all[key] || {}), [i]: box.checked };
        try {
          localStorage.setItem(CHECKS_KEY, JSON.stringify(all));
        } catch {
          /* ignore */
        }
        const done = ul.querySelectorAll('input:checked').length;
        progress.textContent = `${done} of ${a.requirements.length} ready`;
        if (done === a.requirements.length) celebrate();
      });
      const text = el('span');
      text.append(el('strong', r.item), document.createTextNode(r.detail ? ` ${r.detail}` : ''));
      lab.append(box, text);
      li.append(lab);
      ul.append(li);
    });
    const progress = el('p', `${Object.values(state).filter(Boolean).length} of ${a.requirements.length} ready`, 'progress-line');
    grid.append(section('What you need', 'checklist', progress, ul));
  }
  nodes.push(grid);

  if (a.questions.length) {
    const qs = el('div', null, 'answers');
    for (const q of a.questions) {
      const card = el('article', null, 'answer-card card-surface');
      card.append(el('h4', q.question));
      const t = area({ rows: 8, value: q.draft });
      t.value = q.draft;
      const counter = wordCounter(t);
      const actions = el('div', null, 'row-actions');
      const copy = button('Copy', 'copy', 'button small ghost');
      copy.addEventListener('click', () => copyText(t.value));
      const polish = button('Polish in Essay review', 'pen', 'button small');
      polish.addEventListener('click', () => {
        sessionStorage.setItem(HANDOFF, JSON.stringify({ prompt: q.question, draft: t.value }));
        location.hash = '#ai/essay';
      });
      actions.append(counter, copy, polish);
      card.append(t, actions);
      qs.append(card);
    }
    nodes.push(section('Your answers, first drafts', 'pen', el('p', 'Built only from your profile and résumé. Fill in any [brackets] and make each one sound like you.', 'fine'), qs));
  }
  if (a.plan.length) {
    const ol = el('ol', null, 'timeline');
    for (const p of a.plan) {
      const li = el('li');
      li.append(el('strong', p.when), el('span', p.task));
      ol.append(li);
    }
    nodes.push(section('Your plan', 'calendar', ol));
  }
  if (a.tips.length) nodes.push(section('Tips', 'bolt', bulletList(a.tips, 'mint')));
  if (safeLink(url)) nodes.push(externalLink('Open the listing', url, 'button ghost'));
  return nodes;
}

// ---- Interview practice --------------------------------------------------------------------

const VOICE_ERRORS = {
  'not-allowed': 'Microphone access is blocked. Click the icon at the left of the address bar, allow the microphone for this site, then press the mic again.',
  'service-not-allowed': 'This browser has speech recognition turned off. Try Chrome, Edge or Safari, or type your answer.',
  'audio-capture': 'No microphone was found. Plug one in or check your sound settings, then try again.',
  network: 'Voice answers need an internet connection. Check yours and try again.',
  'no-speech': 'We didn’t hear anything. Press the mic and start talking.',
  'language-not-supported': 'Voice answers aren’t available for your browser’s language. Type your answer instead.',
};

/** Dictation for a textarea using the browser's speech recognition. */
function voiceInput(answer, counter) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = button('Answer by voice', 'mic', 'button ghost');
  const hint = el('p', '', 'fine voice-hint');
  hint.setAttribute('aria-live', 'polite');
  hint.hidden = true;
  const label = () => mic.querySelector('span:last-child');
  const say = (text, isError = false) => {
    hint.textContent = text;
    hint.hidden = !text;
    hint.classList.toggle('error', isError);
  };
  if (!SpeechRec) {
    mic.disabled = true;
    mic.title = 'Voice answers work in Chrome, Edge and Safari.';
    say('Voice answers work in Chrome, Edge and Safari. In this browser, type your answer.');
    return { mic, hint, stop() {} };
  }
  let rec = null;
  let wanted = false;
  let failed = false;
  let base = '';
  let heard = '';
  let restarts = 0;
  const render = (interim = '') => {
    answer.value = [base, heard, interim].join(' ').replace(/\s+/g, ' ').trim();
    counter.update();
    answer.scrollTop = answer.scrollHeight;
  };
  const finish = () => {
    rec = null;
    wanted = false;
    answer.readOnly = false;
    mic.classList.remove('recording');
    mic.setAttribute('aria-pressed', 'false');
    label().textContent = 'Answer by voice';
    if (!failed) say(heard.trim() ? 'Got it. Edit the text if anything is off, then get feedback.' : '');
  };
  const listen = () => {
    rec = new SpeechRec();
    rec.lang = /^en/i.test(navigator.language || '') ? navigator.language : 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onstart = () => {
      mic.classList.add('recording');
      mic.setAttribute('aria-pressed', 'true');
      label().textContent = 'Stop recording';
      answer.readOnly = true;
      say('Listening… speak your answer, then press Stop recording.');
    };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript;
        if (e.results[i].isFinal) heard += ` ${text}`;
        else interim += ` ${text}`;
      }
      restarts = 0;
      render(interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'aborted') return;
      failed = true;
      wanted = false;
      say(VOICE_ERRORS[e.error] || 'Voice input stopped. Press the mic to try again, or type your answer.', true);
    };
    rec.onend = () => {
      render();
      // Browsers end a session after a pause; keep listening until the student presses Stop.
      if (wanted && restarts < 3) {
        restarts++;
        try {
          listen();
          return;
        } catch {
          /* fall through */
        }
      }
      finish();
    };
    rec.start();
  };
  mic.addEventListener('click', () => {
    if (rec) {
      wanted = false;
      rec.stop();
      return;
    }
    base = answer.value.trim();
    heard = '';
    failed = false;
    restarts = 0;
    wanted = true;
    try {
      listen();
    } catch {
      failed = true;
      say('Couldn’t start the microphone. Reload the page and try again.', true);
      finish();
    }
  });
  return {
    mic,
    hint,
    stop() {
      if (!rec) return;
      wanted = false;
      rec.stop();
    },
  };
}

function buildInterview() {
  const wrap = el('div', null, 'tool-body interview');
  const setup = el('div', null, 'tool-form card-surface');
  const role = input({ maxLength: 200, placeholder: 'e.g. Undergraduate researcher, Doe Lab (neuroscience)' });
  const list = el('datalist');
  list.id = 'role-options';
  for (const t of targets()) list.append(Object.assign(el('option'), { value: t.title.slice(0, 120) }));
  role.setAttribute('list', 'role-options');
  const details = area({ rows: 4, maxLength: 4000, placeholder: 'Optional: paste the listing or what the lab works on, for sharper questions.' });
  const start = button('Start practice', 'mic', 'button big');
  setup.append(field('What are you interviewing for?', role), list, field('Details', details), start);
  const stage = el('div', null, 'interview-stage');
  wrap.append(setup, stage);

  let session = null;

  function dots() {
    const d = el('div', null, 'progress-dots');
    session.questions.forEach((_, i) => {
      const s = el('span', null, i < session.idx ? 'done' : i === session.idx ? 'now' : '');
      d.append(s);
    });
    return d;
  }
  function scoreDots(n) {
    const d = el('div', null, 'score-dots');
    d.setAttribute('aria-label', `${n} out of 5`);
    for (let i = 1; i <= 5; i++) d.append(el('span', null, i <= n ? 'on' : ''));
    return d;
  }
  function askCurrent() {
    const q = session.questions[session.idx];
    const card = el('div', null, 'question-card card-surface');
    card.append(dots(), el('p', `Question ${session.idx + 1} of ${session.questions.length}`, 'eyebrow-line'), el('h2', q));
    const answer = area({ rows: 7, maxLength: 4000, placeholder: 'Answer as you would out loud. Aim for about a minute.' });
    const counter = wordCounter(answer);
    const actions = el('div', null, 'row-actions');
    const voice = voiceInput(answer, counter);
    actions.append(voice.mic);
    const submit = button('Get feedback', 'sparkle', 'button');
    actions.append(counter, submit);
    card.append(answer, actions, voice.hint);
    const feedback = el('div');
    stage.replaceChildren(card, feedback);
    answer.focus();
    submit.addEventListener('click', async () => {
      voice.stop();
      if (answer.value.trim().length < 5) return toast('Write or say your answer first.');
      await busy(submit, 'Reading your answer…', async () => {
        try {
          const { feedback: f } = await proPost('/api/pro/interview/answer', { role: session.role, question: q, answer: answer.value, profile: profilePayload() });
          session.answers.push({ q, a: answer.value, score: f.score });
          const fb = el('div', null, 'feedback card-surface');
          fb.append(scoreDots(f.score));
          if (f.good) fb.append(section('What worked', 'check', el('p', f.good)));
          if (f.improve) fb.append(section('Make it stronger', 'bolt', el('p', f.improve)));
          if (f.example) fb.append(section('A stronger answer could sound like', 'chat', el('blockquote', f.example)));
          const last = session.idx === session.questions.length - 1;
          const next = button(last ? 'See my summary' : 'Next question', 'arrow', 'button');
          next.addEventListener('click', () => {
            voice.stop();
            session.idx++;
            last ? summary() : askCurrent();
          });
          fb.append(next);
          feedback.replaceChildren(fb);
          submit.disabled = true;
          fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch (e) {
          feedback.replaceChildren(errorBox(e.message));
        }
      });
    });
  }
  function summary() {
    const avg = session.answers.reduce((n, x) => n + x.score, 0) / Math.max(1, session.answers.length);
    const card = el('div', null, 'summary card-surface');
    card.append(scoreRing(avg * 20, 'overall'), el('h2', avg >= 4 ? 'You’re ready. Nice work.' : avg >= 3 ? 'Solid. A bit more practice will help.' : 'Good start. Practice these again.'));
    const ul = el('ul', null, 'summary-list');
    for (const x of session.answers) {
      const li = el('li');
      li.append(scoreDots(x.score), el('span', x.q));
      ul.append(li);
    }
    const again = button('Practice again', 'refresh', 'button');
    again.addEventListener('click', () => start.click());
    card.append(ul, again);
    stage.replaceChildren(card);
    if (avg >= 4) celebrate();
  }
  start.addEventListener('click', async () => {
    if (role.value.trim().length < 3) return toast('Say what you’re interviewing for.');
    if (!(await ensurePro('Practice an interview'))) return;
    stage.replaceChildren(loadingCard('Writing questions for this role…'));
    await busy(start, 'Preparing…', async () => {
      try {
        const { interview } = await proPost('/api/pro/interview/start', { role: role.value, details: details.value, profile: profilePayload(), resume: getResume() });
        session = { role: role.value, questions: interview.questions, idx: 0, answers: [] };
        if (interview.intro) toast(interview.intro);
        askCurrent();
      } catch (e) {
        stage.replaceChildren(errorBox(e.message));
      }
    });
  });
  return wrap;
}

// ---- Recommendation letters -------------------------------------------------------------------

function buildLetter() {
  const wrap = el('div', null, 'tool-body two-col');
  const left = el('div', null, 'tool-form card-surface');
  const who = input({ maxLength: 100, placeholder: 'e.g. Professor Jane Ray' });
  const relation = input({ maxLength: 200, placeholder: 'e.g. My BIOL 12 professor; I’ve worked in her lab since June' });
  const knows = area({ rows: 5, maxLength: 2000, placeholder: 'What they’ve seen you do: projects, grades, how you worked, anything specific.' });
  const forWhat = input({ maxLength: 300, placeholder: 'e.g. NIH Summer Internship Program' });
  forWhat.setAttribute('list', 'letter-targets');
  const dl = el('datalist');
  dl.id = 'letter-targets';
  for (const t of targets()) dl.append(Object.assign(el('option'), { value: t.title.slice(0, 120) }));
  const due = input({ type: 'date' });
  const go = button('Write my request', 'sparkle', 'button big');
  const row = el('div', null, 'inline-fields');
  row.append(field('What it’s for', forWhat), field('Letter due', due));
  left.append(field('Who are you asking?', who), field('How do they know you?', relation), field('What they know about your work', knows), row, dl, go);
  const right = el('div', null, 'tool-result ds-paper ds-lamp');
  right.append(emptyResult('mail', 'Your request kit shows up here', 'A short, respectful email and a brag sheet you can attach, plus when to send reminders.'));
  go.addEventListener('click', async () => {
    if (!who.value.trim()) return toast('Add who you’re asking.');
    if (!(await ensurePro('Ask for a recommendation'))) return;
    right.replaceChildren(loadingCard('Writing your request…'));
    await busy(go, 'Writing…', async () => {
      try {
        const { letter } = await proPost('/api/pro/letter', {
          recommender: who.value,
          relation: relation.value,
          knows: knows.value,
          target: forWhat.value,
          deadline: due.value,
          profile: profilePayload(),
          resume: getResume(),
        });
        const to = input({ type: 'email', placeholder: 'Their email' });
        const subj = input({ value: letter.subject });
        subj.value = letter.subject;
        const body = area({ rows: 12 });
        body.value = letter.email;
        const mail = el('div', null, 'mail-card card-surface');
        mail.append(field('To', to), field('Subject', subj), field('Email', body), mailButtons(() => to.value, () => subj.value, () => body.value));
        const brag = el('div', null, 'brag card-surface');
        for (const s of letter.brag) {
          brag.append(el('h4', s.heading), bulletList(s.points));
        }
        const bragText = letter.brag.map((s) => `${s.heading}\n${s.points.map((p) => `- ${p}`).join('\n')}`).join('\n\n');
        const copyBrag = button('Copy brag sheet', 'copy', 'button small ghost');
        copyBrag.addEventListener('click', () => copyText(bragText));
        brag.append(copyBrag);
        const nodes = [section('Your request', 'mail', mail), section('Brag sheet to attach', 'file', brag)];
        if (letter.timeline.length) nodes.push(section('When to send what', 'calendar', bulletList(letter.timeline, 'sky')));
        right.replaceChildren(...nodes);
      } catch (e) {
        right.replaceChildren(errorBox(e.message));
      }
    });
  });
  wrap.append(left, right);
  return wrap;
}

// ---- Local Scout --------------------------------------------------------------------------

const SCOUT_KEY = 'fieldwork-scout';
const SCOUT_HANDOFF = 'fieldwork-scout-handoff';
const YEARS = ['First-year', 'Sophomore', 'Junior', 'Senior', 'Recent graduate', 'Master’s', 'PhD'];
const RADII = [5, 10, 25, 50];
const HOURS = [
  ['either', 'Either'],
  ['full-time', 'Full-time'],
  ['part-time', 'Part-time'],
];
const loadScout = () => {
  try {
    return JSON.parse(localStorage.getItem(SCOUT_KEY) || 'null');
  } catch {
    return null;
  }
};
const saveScout = (v) => {
  try {
    localStorage.setItem(SCOUT_KEY, JSON.stringify(v));
  } catch {
    /* storage full or blocked */
  }
};
const upcomingSeasons = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  const list = m < 5 ? [`Summer ${y}`, `Fall ${y}`, `Spring ${y + 1}`, `Summer ${y + 1}`] : [`Spring ${y + 1}`, `Summer ${y + 1}`, `Fall ${y + 1}`];
  return ['Any time', ...list];
};
let scoutForm = null;
const MAX_CITIES = 5;
/** "Boston, Massachusetts" or "Boston, Massachusetts + 2 more cities". */
const scoutPlaces = (w) => (Array.isArray(w?.places) && w.places.length ? w.places : [{ city: w?.city, state: w?.state }]).filter((x) => x.city);
const placeLine = (w) => {
  const list = scoutPlaces(w);
  return list.length > 1 ? list.map((x) => x.city).join(', ') : list[0] ? `${list[0].city}, ${list[0].state}` : 'your area';
};
const PENDING_KEY = 'fieldwork-scout-pending';
/** Local Scout for this account, or null when unknown. Free: { left, of, per: 'month', resets, open }. Pro: { used, per: 'week', resets }, used from 0 to 1. */
const scoutLeft = () => (signedIn() && proStatus().scout) || null;
const resetText = (s) =>
  new Date(`${s.resets}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', ...(s.per === 'week' ? { weekday: 'long' } : {}) });
/** 2 -> "2", 1.5 -> "1½", 0.5 -> "½" */
const halves = (n) => `${Math.floor(n) || (n % 1 ? '' : 0)}${n % 1 ? '½' : ''}`;
export const freeScoutBadge = () => {
  const s = scoutLeft();
  return !signedIn() ? 'Free with an account' : s ? `${halves(s.left)} of ${s.of} free searches left` : '4 free searches a month';
};
const signedIn = () => !!getState().user || isPro();

/** Ask a guest to sign in for the free search, and run it when they're back. */
function signInForScout(wishes) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ wishes, at: Date.now() }));
  } catch {
    /* storage blocked */
  }
  signInDialog({
    title: 'Sign in to run Local Scout',
    why: 'Local Scout is free with an Internium account: 4 searches a month, checked on employers’ own websites. Sign in and your search starts right away.',
  });
}

/** After signing in, run the search the student asked for. */
export function resumePendingScout() {
  if (!signedIn()) return; // still signed out: keep it for when they are
  let pending = null;
  try {
    pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
    localStorage.removeItem(PENDING_KEY);
  } catch {
    return;
  }
  if (pending?.wishes && Date.now() - pending.at < 60 * 60 * 1000) openScoutFor(pending.wishes, { run: true });
}

/**
 * Run Local Scout on the Discover page with these wishes, e.g. from Home.
 * With run: true the search starts as soon as Discover opens.
 */
export function openScoutFor(wishes, { run = false } = {}) {
  try {
    sessionStorage.setItem(SCOUT_HANDOFF, JSON.stringify({ wishes, run }));
  } catch {
    /* storage blocked */
  }
  if (location.hash.startsWith('#discover')) window.dispatchEvent(new Event('fieldwork:scout-handoff'));
  else location.hash = '#discover';
}
/** The pending handoff, if any (read once). */
export function takeScoutHandoff() {
  try {
    const h = JSON.parse(sessionStorage.getItem(SCOUT_HANDOFF) || 'null');
    sessionStorage.removeItem(SCOUT_HANDOFF);
    return h;
  } catch {
    return null;
  }
}
function scoutHandoff() {
  const h = takeScoutHandoff();
  if (h?.wishes && scoutForm) scoutForm.fill(h.wishes, { run: h.run });
}

function segmented(options, value, onPick) {
  const row = el('div', null, 'segmented');
  row.setAttribute('role', 'radiogroup');
  const buttons = options.map(([v, label]) => {
    const b = el('button', label, 'seg');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => set(v));
    row.append(b);
    return [v, b];
  });
  const set = (v) => {
    for (const [k, b] of buttons) b.setAttribute('aria-checked', String(k === v));
    onPick(v);
  };
  set(value);
  return { row, set };
}

function toggle(label) {
  const l = el('label', null, 'switch');
  const box = input({ type: 'checkbox' });
  l.append(box, el('span', null, 'switch-track'), el('span', label));
  return { node: l, box };
}

function buildScout({ chipSlot } = {}) {
  const scout = createScout({ layout: 'tool', chipSlot });
  scoutForm = scout;
  return scout.node;
}

// Ideas to tap on the Local Scout page: the student's own field first, then common ones.
const SCOUT_IDEAS = ['Research assistant at a hospital or lab', 'Marketing at a local startup', 'Data analysis', 'Software engineering', 'Nonprofits and city government', 'Engineering and manufacturing'];
function scoutIdeas(p = {}) {
  const mine = [p.major, ...String(p.interests || '').split(/[,;]/)].map((s) => String(s || '').trim()).filter((s) => s.length > 2 && s.length < 60);
  return [...new Set([...mine.slice(0, 2), ...SCOUT_IDEAS])].slice(0, 6);
}

/**
 * A Local Scout search box with its results. layout 'tool' is the AI Studio
 * page (the blue search with results below, like Connect); 'band' is the full-width version for Discover.
 * Free accounts get a few smaller searches a month; Pro gets the full one.
 */
export function createScout({ layout = 'tool', chipSlot = null } = {}) {
  const band = layout === 'band';
  const wrap = el(band ? 'section' : 'div', null, band ? 'scout-band' : 'tool-body scout');
  const form = el('form', null, band ? 'scout-band-form' : 'tool-form card-surface scout-form');
  const p = getState().profile;
  const city = input({ placeholder: 'e.g. Cambridge', maxLength: 80, value: p.city || '', required: true });
  const state = el('select');
  fillStateSelect(state, 'Any state');
  state.value = p.state || '';
  let radius = 25;
  const radii = segmented(RADII.map((r) => [r, `${r} mi`]), 25, (v) => (radius = v));
  const what = input({ placeholder: 'e.g. medical devices, marketing, data analysis', maxLength: 200, value: [p.major, p.interests].filter(Boolean).join(', ').slice(0, 200) });
  const year = el('select');
  year.append(Object.assign(el('option', 'Your year'), { value: '' }));
  for (const y of YEARS) year.append(el('option', y));
  if (p.level === 'PhD' || p.level === 'Master’s' || p.level === 'Recent graduate') year.value = p.level;
  const season = el('select');
  for (const s of upcomingSeasons()) season.append(Object.assign(el('option', s), { value: s === 'Any time' ? '' : s }));
  let hours = 'either';
  const hoursSeg = segmented(HOURS, 'either', (v) => (hours = v));
  const paid = toggle('Paid only');
  paid.box.checked = true;
  const remote = toggle('Remote roles are fine too');
  const avoid = input({ placeholder: 'Anything to skip? e.g. sales, unpaid, night shifts', maxLength: 200 });

  const go = button('Scout my area', 'target', band ? 'button gold' : 'button big');
  go.type = 'submit';

  // More than one city (Pro): the first is the City/State above, the rest are chips.
  let extra = [];
  const placesRow = el('div', null, 'scout-places');
  const addBox = el('div', null, 'scout-add-city');
  addBox.hidden = true;
  const addCity = input({ placeholder: 'Another city', maxLength: 80 });
  const addState = el('select');
  fillStateSelect(addState, 'State');
  const addGo = button('Add', 'plus', 'button small');
  addGo.type = 'button';
  const addCancel = el('button', 'Cancel', 'link-button');
  addCancel.type = 'button';
  addBox.append(addCity, addState, addGo, addCancel);
  const addToggle = el('button', null, 'link-button add-city');
  addToggle.type = 'button';
  const paintPlaces = () => {
    placesRow.replaceChildren();
    if (extra.length) placesRow.append(el('span', 'Also searching', 'scout-places-label'));
    extra.forEach((pl, i) => {
      const chip = el('span', `${pl.city}, ${pl.state}`, 'place-chip');
      const x = el('button', null, 'place-chip-x');
      x.type = 'button';
      x.setAttribute('aria-label', `Remove ${pl.city}`);
      x.append(icon('x'));
      x.addEventListener('click', () => {
        extra.splice(i, 1);
        paintPlaces();
        paintNote();
      });
      chip.append(x);
      placesRow.append(chip);
    });
    addToggle.replaceChildren(icon('plus'), el('span', extra.length ? 'Add another city' : 'Search more than one city'));
    if (!isPro()) addToggle.append(el('em', 'Pro', 'pro-tag'));
    addToggle.hidden = extra.length >= MAX_CITIES - 1;
    placesRow.append(addToggle, addBox);
  };
  const commitCity = () => {
    const c = addCity.value.trim();
    if (!c || !addState.value) return toast('Add the city and its state.');
    const dup = [{ city: city.value.trim(), state: state.value }, ...extra].some((x) => x.city.toLowerCase() === c.toLowerCase() && x.state === addState.value);
    if (!dup) extra.push({ city: c, state: addState.value });
    addCity.value = '';
    addBox.hidden = true;
    paintPlaces();
    paintNote();
  };
  addToggle.addEventListener('click', () => {
    if (!isPro()) return toast(inApp() ? 'Searching several cities at once is part of Pro.' : 'Searching several cities at once is part of Pro. Free searches cover one city at a time.');
    addBox.hidden = false;
    addState.value = state.value;
    addCity.focus();
  });
  addGo.addEventListener('click', commitCity);
  addCity.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitCity();
    }
  });
  addCancel.addEventListener('click', () => (addBox.hidden = true));

  // Say it instead of typing it.
  let fillFn = () => {};
  const voice = voiceButton({
    mode: 'scout',
    className: '',
    onResult: (w, { run }) => fillFn(w, { run }),
    onNeedSignIn: () =>
      signInDialog({ title: 'Sign in to search by voice', why: 'Try voice search free with an Internium account: say where and what, and Local Scout does the rest. Pro has unlimited voice search.' }),
  });
  const note = el('p', '', 'fine scout-note');
  const badge = el('em', '', 'free-badge');
  const paintNote = () => {
    badge.hidden = isPro();
    badge.textContent = freeScoutBadge();
    const mine = scoutLeft();
    if (!isPro()) {
      note.textContent = !signedIn()
        ? 'Free with an Internium account: 4 searches a month, up to 8 postings each, all checked on the employer’s own page. Pro searches wider, ranks every posting by fit, and finds local places to email.'
        : mine && mine.left < 1
          ? `You’ve used this month’s free searches. You get ${mine.of} more on ${resetText(mine)}. Until then, we’ll show you matches from our own list.`
          : mine && !mine.open
            ? 'Local Scout has had a busy day and opens again tomorrow. Until then, we’ll show you matches from our own list. They don’t use up your free searches.'
            : 'Up to 8 postings, each checked on the employer’s own page. If nothing turns up, the search isn’t counted. Pro searches wider, ranks every posting by fit, and finds local places to email.';
      go.lastChild.textContent = signedIn() ? 'Scout my area' : 'Sign in and scout';
      return;
    }
    go.lastChild.textContent = extra.length ? `Scout ${extra.length + 1} cities` : 'Scout my area';
    // Paying subscribers have searches included: 60 a month on Pro, no monthly limit on Diamond.
    if (mine && mine.per !== 'week' && typeof mine.left === 'number') {
      const need = 1 + extra.length / 2;
      note.textContent =
        mine.left < need
          ? mine.per === 'day'
            ? `That’s today’s ${mine.of} searches, the fair-use limit. They start again tomorrow.`
            : `You’ve used this month’s ${mine.of} Local Scout searches. They start again on ${resetText(mine)}.`
          : `Takes 1–2 minutes${extra.length ? ' or a little more' : ''}. Included in your plan: ${mine.unlimited ? 'unlimited searches' : `${halves(mine.left)} of ${mine.of} searches left this month`}. If nothing turns up, the search isn’t counted.`;
      return;
    }
    const cost = (creditCost('scout') || 0) + extra.length * (creditCost('scout_city') || 0);
    const left = creditsLeft();
    const used = mine && mine.per === 'week' ? Math.round((Number(mine.used) || 0) * 100) : null;
    const week =
      used > 0 && used < 100 ? ` ${used}% of this week’s Local Scout used${extra.length ? '; more cities use more of it' : ''}. It starts again on ${resetText(mine)}.` : '';
    note.textContent =
      used >= 100
        ? `You’ve used this week’s Local Scout. It starts again on ${resetText(mine)}. Your credits aren’t touched, and every other tool still works.`
        : `Takes 1–2 minutes${extra.length ? ' or a little more' : ''}.${cost ? ` Uses ${cost} credits${left !== null ? ` of your ${left.toLocaleString()}` : ''}.` : ''} If nothing turns up, the credits come back.${week}`;
  };
  const repaint = () => {
    if (!isPro() && extra.length) extra = [];
    paintPlaces();
    paintNote();
  };
  window.addEventListener('fieldwork:plan', repaint);
  window.addEventListener('fieldwork:plan', paintNote);
  window.addEventListener('fieldwork:account', paintNote);
  paintNote();
  paintPlaces();

  const switches = el('div', null, 'row-actions');
  switches.append(paid.node, remote.node);
  if (band) {
    const head = el('div', null, 'scout-band-head');
    const title = el('div');
    const h = el('h2', null, 'scout-band-title');
    h.append(icon('target'), el('span', 'Local Scout'));
    title.append(h, el('p', 'Searches hospitals, labs, local companies, nonprofits and city offices around you — on their own websites — and opens every posting to check it’s still open.', 'scout-band-lead'));
    voice.querySelector('.voice-button-text').textContent = 'Speak your search';
    const side = el('div', null, 'scout-band-side');
    side.append(badge, voice);
    head.append(title, side);
    const row = el('div', null, 'scout-band-row');
    row.append(field('What kind of internship?', what), field('Town or city', city), field('State (optional)', state), field('Distance', radii.row), go);
    const more = el('details', null, 'scout-more');
    more.append(el('summary', 'More options: year, season, hours, pay'));
    const grid = el('div', null, 'scout-more-grid');
    grid.append(field('Year', year), field('When', season), field('Hours', hoursSeg.row), field('Skip', avoid), switches);
    more.append(grid);
    form.append(row, placesRow, more, note);
    wrap.append(head);
  } else {
    // AI Studio: one column like Connect. The blue search on top (type it, pick an idea, or say it),
    // then the results with room to read.
    wrap.classList.add('scout-page');
    form.className = 'connect-hero scout-hero';
    const title = el('div', null, 'connect-hero-title');
    const back = el('a', 'AI Studio', 'back-link');
    back.href = '#ai';
    back.prepend(icon('arrow', 'icon flip'));
    const eyebrow = el('p', 'Local Scout', 'eyebrow-line');
    title.append(eyebrow, el('h1', 'Find what’s open near you.'), badge);
    const ideas = el('div', null, 'connect-ideas');
    for (const x of scoutIdeas(p)) {
      const c = el('button', x, 'connect-idea');
      c.type = 'button';
      c.addEventListener('click', () => {
        what.value = x;
        what.focus();
      });
      ideas.append(c);
    }
    what.id = 'scout-what';
    const label = el('label', 'What kind of internship?', 'connect-hero-label');
    label.htmlFor = 'scout-what';
    voice.classList.add('on-dark');
    voice.querySelector('.voice-button-text').textContent = 'Speak your search';
    const search = el('div', null, 'connect-search scout-what-row');
    search.append(what, voice);
    const where = el('div', null, 'scout-hero-row');
    where.append(field('Town or city', city), field('State (optional)', state), field('How far', radii.row), go);
    const more = el('details', null, 'scout-more');
    more.append(el('summary', 'More options: year, season, hours, pay'));
    const grid = el('div', null, 'scout-more-grid');
    grid.append(field('Year', year), field('When', season), field('Hours', hoursSeg.row), field('Skip', avoid), switches);
    more.append(grid);
    const foot = el('div', null, 'connect-hero-foot');
    foot.append(note, ...(chipSlot ? [chipSlot] : []));
    form.append(
      heroArt('radar'),
      back,
      title,
      el('p', 'Job boards miss local places. Local Scout reads the websites of hospitals, labs, local companies, nonprofits and city offices near you, and keeps only the postings that are still open.', 'connect-hero-lead'),
      ideas,
      label,
      search,
      where,
      placesRow,
      more,
      foot,
    );
  }

  const out = el('div', null, band ? 'scout-band-results' : 'tool-result');
  const last = loadScout();
  if (last?.result && band) {
    // Keep Discover tidy: earlier results are one click away.
    const show = el('button', `Show your last Local Scout results (${placeLine(last.wishes)}, ${shortDate(last.at)})`, 'link-button');
    show.type = 'button';
    show.addEventListener('click', () => out.replaceChildren(...renderScout(last.result, last.wishes, last.at, () => form.requestSubmit())));
    out.append(show);
  } else if (last?.result) out.replaceChildren(...renderScout(last.result, last.wishes, last.at, () => form.requestSubmit()));
  else if (!band)
    out.append(emptyResult('target', 'Internships near you show up here', 'We search employers’ own websites around your city — hospitals, labs, local companies, nonprofits, city offices — then open every posting to make sure it’s real and still open.'));
  // Results from another device: show them unless a search is running here.
  window.addEventListener('fieldwork:synced', (e) => {
    const s = e.detail.includes('scout') && !go.disabled && loadScout();
    if (s?.result) out.replaceChildren(...renderScout(s.result, s.wishes, s.at, () => form.requestSubmit()));
  });
  // Another Local Scout box (Studio or Discover) finished a search: show it here too.
  window.addEventListener('fieldwork:scout-results', (e) => {
    if (e.detail?.from !== wrap && e.detail?.saved) out.replaceChildren(...renderScout(e.detail.saved.result, e.detail.saved.wishes, e.detail.saved.at, () => form.requestSubmit()));
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!city.value.trim()) return toast('Add a town to search around.');
    // The state is optional: work it out from the town ("Boston", "Buffalo NY") when we can.
    if (!state.value || city.value.includes(',')) {
      const t = await fetch(`/api/place?q=${encodeURIComponent(city.value.trim())}`).then((r) => r.json()).catch(() => null);
      if (t?.city && t.stateName) {
        city.value = t.city;
        if (!state.value) state.value = t.stateName;
      }
      if (!state.value) return toast(t?.many ? `More than one state has a ${city.value.trim()}. Pick the state too.` : 'We don’t know that town. Pick its state.');
    }
    if (what.value.trim().length < 2) return toast('Say what kind of internship you want.');
    const full = isPro();
    const wishes = {
      city: city.value.trim(),
      state: state.value,
      ...(full && extra.length ? { places: [{ city: city.value.trim(), state: state.value }, ...extra] } : {}),
      radius,
      field: what.value.trim(),
      level: year.value,
      season: season.value,
      hours,
      paidOnly: paid.box.checked,
      remote: remote.box.checked,
      avoid: avoid.value.trim(),
    };
    if (!signedIn()) return signInForScout(wishes);
    // No free search to run right now: go straight to the openings we already have.
    const s = scoutLeft();
    if (!full && s && (s.left < 1 || !s.open)) return showListed(out, wishes, s.left < 1 ? 'used' : 'busy', s);
    const steps = scoutProgress(wishes);
    out.replaceChildren(steps.node);
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    await busy(go, 'Scouting…', async () => {
      try {
        const progress = (evt) => steps.set(evt.stage, evt.text);
        const done = full
          ? await proStream('/api/pro/scout', { wishes, profile: profilePayload(), resume: getResume() }, undefined, progress)
          : await proStream('/api/scout/lite', { wishes }, undefined, progress);
        if (!done) throw new Error('The search was cut off. Try again.');
        if (done.dropped?.length) toast(`Free searches cover one city, so this searched ${wishes.city} only. Pro searches several cities at once.`);
        const result = { postings: done.postings || [], contacts: done.contacts || [], stats: done.stats || {}, refunded: !!done.refunded, lite: !!done.lite };
        const saved = { wishes, result, at: new Date().toISOString() };
        saveScout(saved);
        if (!result.refunded) {
          schoolTrack('scout');
          logActivity('scout');
          for (const p of result.postings) schoolEmployer(p, 'found');
        }
        out.replaceChildren(...renderScout(result, wishes, saved.at, () => form.requestSubmit()));
        window.dispatchEvent(new CustomEvent('fieldwork:scout-results', { detail: { from: wrap, saved } }));
        if (result.postings.length) celebrate();
      } catch (err) {
        if (err.code === 'signin_required') {
          out.replaceChildren();
          signInForScout(wishes);
        } else if (['free_busy', 'free_used', 'scout_week'].includes(err.code)) await showListed(out, wishes, err.code, null, err.message);
        else out.replaceChildren(errorBox(err.message));
      } finally {
        paintNote();
        refreshStatus(); // searches left
      }
    });
  });
  wrap.append(form, out);
  fillFn = (w, opts) => api.fill(w, opts);

  const api = {
    node: wrap,
    /** Fill the search; with run, start it right away. */
    fill(w = {}, { run = false } = {}) {
      const list = scoutPlaces(w);
      if (list[0]) {
        city.value = list[0].city;
        if (list[0].state) state.value = list[0].state;
      }
      extra = isPro() ? list.slice(1, MAX_CITIES).map((x) => ({ city: x.city, state: x.state })) : [];
      if (w.field) what.value = w.field;
      if (RADII.includes(Number(w.radius))) radii.set(Number(w.radius));
      // A voice search says everything it knows; an empty value means 'any'.
      if (typeof w.level === 'string') year.value = YEARS.includes(w.level) ? w.level : '';
      if (typeof w.season === 'string') {
        if (w.season && ![...season.options].some((o) => o.value === w.season)) season.append(Object.assign(el('option', w.season), { value: w.season }));
        season.value = w.season;
      }
      if (['either', 'full-time', 'part-time'].includes(w.hours)) hoursSeg.set(w.hours);
      if (typeof w.paidOnly === 'boolean') paid.box.checked = w.paidOnly;
      if (typeof w.remote === 'boolean') remote.box.checked = w.remote;
      if (typeof w.avoid === 'string' && w.avoid) avoid.value = w.avoid;
      paintPlaces();
      paintNote();
      if (run && city.value.trim() && what.value.trim().length >= 2) form.requestSubmit();
      else (what.value.trim() ? city : what).focus();
    },
    scrollIntoView() {
      wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
  };
  return api;
}

/**
 * Local Scout can't run right now (this month's or this week's searches are used, or the free ones are
 * full for today): say so plainly and show openings from our own list, which costs nothing.
 */
async function showListed(out, w, why, s, message = '') {
  const busyDay = why === 'busy' || why === 'free_busy';
  const text = message || (busyDay ? 'Local Scout has had a busy day and opens again tomorrow. This search wasn’t counted.' : `You’ve used this month’s free searches. You get ${s.of} more on ${resetText(s)}.`);
  const head = el('div', null, 'scout-listed card-surface');
  head.append(el('h3', busyDay ? 'Local Scout is full for today' : 'No Local Scout searches left right now'), el('p', text));
  const list = el('div', null, 'cards');
  const more = el('a', 'See everything in Discover', 'button ghost scout-listed-more');
  more.href = `/?${new URLSearchParams({ q: `${w.field} internships in ${w.city}, ${w.state}`, type: 'internship' })}#discover`;
  out.replaceChildren(head, el('p', 'Looking through our own list…', 'fine'));
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Close by first, then within 100 miles, then anywhere in the US.
  const near = { city: w.city, state: w.state };
  const radius = Number(w.radius) || 25;
  let found = [];
  let where = '';
  for (const [area, words] of [[{ ...near, radius }, `near ${w.city}`], [{ ...near, radius: 100 }, `within 100 miles of ${w.city}`], [{}, 'anywhere in the US']]) {
    const params = new URLSearchParams({ q: w.field, season: w.season || '', remote: String(!!w.remote), level: w.level || getState().profile.level || 'Undergraduate', ...area });
    found = await fetch(`/api/internships?${params}`).then((r) => r.json()).then((d) => d.results || [], () => []);
    where = words;
    if (found.length) break;
  }
  list.append(...found.slice(0, 8).map((r) => opportunityCard(r)));
  out.replaceChildren(
    head,
    el('h3', found.length ? `From our list, ${where}` : 'Nothing in our list matches today', 'scout-listed-title'),
    el('p', found.length ? 'These come from the internship list we update ourselves. Local Scout also checks local employers that aren’t on it.' : 'Try a broader field in Discover.', 'fine'),
    list,
    more,
  );
}

function scoutProgress(w) {
  const node = el('div', null, 'scout-progress card-surface');
  node.append(el('h3', `Scouting around ${placeLine(w)}`));
  const list = el('ol', null, 'progress-steps');
  const STEPS = [
    ['search', 'Searching employers’ sites near you'],
    ['read', 'Opening every posting to check it'],
    ['rank', 'Ranking what fits you'],
  ];
  const items = new Map();
  for (const [key, label] of STEPS) {
    const li = el('li', null, 'step-item');
    const text = el('span', label);
    li.append(el('span', null, 'step-dot'), text);
    list.append(li);
    items.set(key, { li, text });
  }
  const detail = el('p', 'Starting…', 'fine');
  node.append(list, detail);
  const set = (stage, message) => {
    let passed = true;
    for (const [key] of STEPS) {
      const it = items.get(key);
      it.li.classList.toggle('now', key === stage);
      if (key === stage) passed = false;
      it.li.classList.toggle('done', passed && key !== stage);
    }
    if (message) detail.textContent = message;
  };
  set('search');
  return { node, set };
}

function fitBadge(fit) {
  const tone = fit >= 80 ? 'high' : fit >= 60 ? 'mid' : 'low';
  const b = el('span', null, `fit-badge ${tone}`);
  b.append(el('strong', String(fit)), el('small', 'fit'));
  b.title = `Fit score ${fit} of 100`;
  return b;
}

function scoutCard(p, i) {
  const card = el('article', null, 'scout-card card-surface');
  card.style.setProperty('--i', i);
  const top = el('div', null, 'scout-top');
  const heading = el('div', null, 'scout-heading');
  heading.append(el('p', p.employer || 'Employer', 'scout-employer'), el('h3', p.title || 'Internship'));
  top.append(heading);
  if (typeof p.fit === 'number') top.append(fitBadge(p.fit));
  const chips = el('div', null, 'chip-row');
  if (p.status === 'open') chips.append(el('span', 'Checked: open', 'meta-chip ok'));
  if (p.distance != null) chips.append(el('span', `${p.distance <= 1 ? 'Under 1 mi' : `${p.distance} mi`}${p.near ? ` from ${p.near.split(',')[0]}` : ' away'}`, 'meta-chip'));
  else if (p.location) chips.append(el('span', p.location, 'meta-chip'));
  if (p.workplace) chips.append(el('span', p.workplace[0].toUpperCase() + p.workplace.slice(1), 'meta-chip'));
  if (p.hours) chips.append(el('span', p.hours === 'part-time' ? 'Part-time' : 'Full-time', 'meta-chip'));
  if (p.pay) chips.append(el('span', p.pay, 'meta-chip pay'));
  const d = daysUntil(p.deadline);
  if (p.deadline) chips.append(el('span', `Due ${shortDate(p.deadline + 'T12:00:00')}${d !== null ? ` · ${d} days` : ''}`, `meta-chip ${d !== null && d <= 14 ? 'hot' : ''}`));
  card.append(top, chips);
  if (p.why) card.append(el('p', p.why, 'scout-why'));
  const facts = el('dl', null, 'scout-facts');
  const fact = (k, v) => v && facts.append(el('dt', k), el('dd', v));
  fact('Who can apply', p.eligibility);
  fact('How to apply', p.howToApply);
  fact('Starts', p.start);
  fact('Before you apply', p.check);
  if (facts.childElementCount) card.append(facts);
  const actions = el('div', null, 'row-actions');
  const apply = externalLink('Apply on their site', p.applyUrl || p.url);
  apply.className = 'button';
  const id = `scout:${(p.applyUrl || p.url).slice(0, 200)}`;
  const item = { id, title: `${p.title} — ${p.employer}`.slice(0, 200), url: p.applyUrl || p.url };
  const patch = { status: 'Preparing', ...(p.deadline ? { deadline: p.deadline } : {}), notes: [p.pay, p.location].filter(Boolean).join(' · ').slice(0, 300) };
  const build = button('Apply with Internium', 'sparkle', 'button pro-action');
  build.addEventListener('click', () => startApplying(item, patch));
  const add = button('Add to Applications', 'plus', 'button ghost');
  add.addEventListener('click', () => {
    const r = track(item);
    if (r === 'full') return toast('Applications is full. Remove one first.');
    if (r === 'added') updateApplication(id, patch);
    add.disabled = true;
    add.querySelector('span:last-child').textContent = 'Added';
    toast(r === 'exists' ? 'Already in Applications.' : 'Added to Applications.', { label: 'Start applying', href: workspaceHref(id) });
  });
  add.className = 'button quiet';
  actions.append(apply, build, add);
  card.append(actions);
  return card;
}

function contactCard(c, wishes) {
  const card = el('article', null, 'contact-card');
  const head = el('div', null, 'contact-head');
  head.append(el('h4', c.name));
  const site = externalLink('Website', c.url);
  site.className = 'link-button';
  head.append(site);
  card.append(head);
  if (c.why) card.append(el('p', c.why, 'fine'));
  if (c.email) card.append(el('p', `Email on their site: ${c.email}`, 'contact-email'));
  const draft = button('Draft an intro email', 'mail', 'button small ghost');
  const box = el('div');
  draft.addEventListener('click', async () => {
    if (!(await ensurePro('Write to a local employer'))) return;
    box.replaceChildren(loadingCard('Writing a short, specific note…'));
    await busy(draft, 'Writing…', async () => {
      try {
        const { email } = await proPost('/api/pro/local-email', { org: c.name, why: c.why, wishes, profile: profilePayload(), resume: getResume() });
        const to = input({ type: 'email', value: c.email || '', placeholder: 'Their email' });
        const subj = input({ value: email.subject });
        const body = area({ rows: 9 });
        body.value = email.body;
        const mail = el('div', null, 'mail-card card-surface');
        mail.append(field('To', to), field('Subject', subj), field('Email', body), mailButtons(() => to.value, () => subj.value, () => body.value));
        box.replaceChildren(mail);
      } catch (e) {
        box.replaceChildren(errorBox(e.message));
      }
    });
  });
  card.append(draft, box);
  return card;
}

function renderScout(result, wishes, at, rerun) {
  const nodes = [];
  const head = el('div', null, 'scout-summary card-surface');
  const n = result.postings.length;
  const title = el('div');
  title.append(
    el('p', `Near ${placeLine(wishes)} · within ${wishes.radius} mi`, 'eyebrow-line'),
    el('h2', n ? `${n} open internship${n === 1 ? '' : 's'} for you` : 'No open postings passed our checks'),
    el(
      'p',
      `${result.stats?.found ?? 0} found on the web, ${result.stats?.checked ?? n} confirmed on the employer’s own page · ${shortDate(at)}${result.refunded ? (result.lite ? ' · your free search wasn’t used up' : ' · your credits were returned') : ''}${result.lite ? ' · free search, closest first' : ''}`,
      'fine',
    ),
  );
  const again = button('Search again', 'refresh', 'button small ghost');
  again.addEventListener('click', rerun);
  head.append(title, again);
  nodes.push(head);
  if (n) {
    const list = el('div', null, 'scout-list');
    result.postings.forEach((p, i) => list.append(scoutCard(p, i)));
    nodes.push(list);
  } else {
    nodes.push(
      el(
        'p',
        'Try a wider distance, a broader kind of work, or turn off “Paid only”. Small employers often don’t post at all — the places below are worth a direct email.',
        'empty-line',
      ),
    );
  }
  if (result.lite && !inApp()) {
    const up = el('div', null, 'lite-upsell card-surface');
    up.append(
      el('h3', 'Want the full search?'),
      el('p', 'Pro looks at more than twice as many employers, ranks every posting by how well it fits you, tells you what to fix before applying, and finds local places that take interns without posting — with an intro email ready to send.', 'fine'),
    );
    const go = el('a', 'See Pro', 'button gold');
    go.href = '#plans';
    up.append(go);
    nodes.push(up);
  }
  if (result.contacts?.length) {
    const box = el('div', null, 'contacts');
    for (const c of result.contacts) box.append(contactCard(c, wishes));
    nodes.push(section('Worth contacting directly', 'mail', el('p', 'Local organizations in your field that take interns but had no posting we could find. A short, specific email often works.', 'fine'), box));
  }
  return nodes;
}
