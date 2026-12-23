// /resume-check: drop a résumé, get a score and the first fixes. No account.
// The page has three states on <body data-check>: '' (the blank sheet), 'busy' (the reading room) and
// 'done' (the review). The hero steps aside while the reading room and the review take the stage.
import { $, toast } from './ui.js';
import { checkProgress, checkView, runCheck, MAX_FILE } from './resume-result.js';
import { linesFromFile, linesFromText } from './resume-read.js';
import { moment } from './moments.js';

const drop = $('check-drop');
const file = $('check-file');
const text = $('check-text');
const target = $('check-target');
const result = $('check-output');
const error = $('check-error');
const FILES = /\.(pdf|docx|txt)$/i;
let busy = false;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const toTop = () => scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });

/** Whether this visitor can still start the free trial (the server knows; '' when nothing is on sale). */
async function offerFor() {
  try {
    const [config, status] = await Promise.all([fetch('/api/config').then((r) => r.json()), fetch('/api/pro/status').then((r) => r.json())]);
    if (!config?.pro?.checkout) return { offer: '' };
    return { offer: status?.trialOffer ? 'trial' : 'pro', week: !!config.pro.checkout.plans?.includes('week') };
  } catch {
    return { offer: '' };
  }
}

function setState(state) {
  document.body.dataset.check = state;
}

async function check(input) {
  if (busy) return;
  busy = true;
  error.hidden = true;
  // The student's own lines for the reading room, read here and never sent separately.
  const lines = input.file ? await linesFromFile(input.file) : linesFromText(input.text);
  const progress = checkProgress({ lines, name: input.file?.name || '' });
  result.replaceChildren(progress.node);
  result.hidden = false;
  setState('busy');
  toTop();
  result.focus({ preventScroll: true });
  try {
    const [data, offer] = await Promise.all([
      runCheck({ ...input, target: target.value.trim(), onStage: (s) => progress.step(s === 'sent' ? 1 : 0) }),
      offerFor(),
    ]);
    progress.done();
    if (!reduced()) await new Promise((r) => setTimeout(r, 450));
    result.replaceChildren(checkView(data.check, { ...offer, base: '/' }));
    setState('done');
    toTop();
    result.focus({ preventScroll: true });
    moment('result', { from: 'resume' });
  } catch (e) {
    setState('');
    result.hidden = true;
    result.replaceChildren();
    error.textContent = e.message;
    error.hidden = false;
    error.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' });
  } finally {
    progress.stop();
    busy = false;
    file.value = '';
  }
}

function useFile(f) {
  if (!f) return;
  error.hidden = true;
  if (!FILES.test(f.name)) return toast('Use a PDF, Word (.docx) or text file.');
  if (f.size > MAX_FILE) return toast('That file is over 4 MB.');
  check({ file: f });
}

drop.addEventListener('click', () => file.click());
file.addEventListener('change', () => useFile(file.files[0]));
for (const type of ['dragover', 'dragenter'])
  drop.addEventListener(type, (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  useFile(e.dataTransfer.files[0]);
});
// Dropping anywhere on the blank page works too (desktop).
addEventListener('dragover', (e) => {
  if (!busy && e.dataTransfer?.types?.includes('Files')) {
    e.preventDefault();
    drop.classList.add('over');
  }
});
addEventListener('drop', (e) => {
  if (busy || !e.dataTransfer?.files?.length || drop.contains(e.target)) return;
  e.preventDefault();
  drop.classList.remove('over');
  useFile(e.dataTransfer.files[0]);
});
addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) drop.classList.remove('over');
});

$('check-paste').addEventListener('submit', (e) => {
  e.preventDefault();
  error.hidden = true;
  if (text.value.trim().length < 150) {
    text.focus();
    return toast('Paste your whole résumé first.');
  }
  check({ text: text.value });
});
$('check-again').addEventListener('click', () => {
  setState('');
  result.hidden = true;
  result.replaceChildren();
  toTop();
  drop.focus({ preventScroll: true });
});
