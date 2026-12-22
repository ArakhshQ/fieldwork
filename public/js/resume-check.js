// /resume-check: drop a résumé, get a score and the first fixes. No account.
import { $, toast } from './ui.js';
import { checkProgress, checkView, runCheck, MAX_FILE } from './resume-result.js';

const drop = $('check-drop');
const file = $('check-file');
const text = $('check-text');
const target = $('check-target');
const start = $('check-start');
const result = $('check-output');
const FILES = /\.(pdf|docx|txt)$/i;
let busy = false;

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

async function check(input) {
  if (busy) return;
  busy = true;
  document.body.dataset.check = 'busy';
  const progress = checkProgress();
  result.replaceChildren(progress.node);
  result.hidden = false;
  result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const [data, offer] = await Promise.all([runCheck({ ...input, target: target.value.trim() }), offerFor()]);
    result.replaceChildren(checkView(data.check, { ...offer, base: '/' }));
    document.body.dataset.check = 'done';
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    document.body.dataset.check = '';
    result.hidden = true;
    result.replaceChildren();
    $('check-error').textContent = e.message;
    $('check-error').hidden = false;
    start.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } finally {
    progress.stop();
    busy = false;
    file.value = '';
  }
}

function useFile(f) {
  if (!f) return;
  $('check-error').hidden = true;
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
$('check-paste').addEventListener('submit', (e) => {
  e.preventDefault();
  $('check-error').hidden = true;
  if (text.value.trim().length < 150) {
    text.focus();
    return toast('Paste your whole résumé first.');
  }
  check({ text: text.value });
});
$('check-again').addEventListener('click', () => {
  document.body.dataset.check = '';
  result.hidden = true;
  result.replaceChildren();
  scrollTo({ top: 0, behavior: 'smooth' });
});
