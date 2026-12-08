// The student's own résumé file (PDF or Word), kept in this browser's IndexedDB and, when they're
// signed in, in their account (cloud-save.js). It is attached to emails sent from Gmail and offered
// in every application. No AI reads it unless the student asks Pro to turn it into text.
import { el, toast } from './ui.js';
import { icon } from './icons.js';

const DB = 'fieldwork';
const STORE = 'files';
const KEY = 'resume';
export const MAX_RESUME_BYTES = 4 * 1024 * 1024;
let cache; // undefined = not loaded yet, null = none
const cards = new Set();
window.addEventListener('fieldwork:resume-file', () => {
  for (const c of cards) (c.isConnected ? c.paint() : cards.delete(c));
});

function open() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('This browser can’t store files.'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Couldn’t open storage.'));
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
  });
}

/** { name, type, size, savedAt, bytes } or null */
export async function getResumeFile() {
  if (cache !== undefined) return cache;
  try {
    cache = (await tx('readonly', (s) => s.get(KEY))) || null;
  } catch {
    cache = null;
  }
  return cache;
}

/** The same, read again from the browser (another tab may have changed it). Throws when it can’t be read. */
export async function readResumeFile() {
  cache = (await tx('readonly', (s) => s.get(KEY))) || null;
  return cache;
}

/** Keep a file that came from the student’s account. */
export async function putResumeFile(item) {
  await tx('readwrite', (s) => s.put(item, KEY));
  cache = item;
  window.dispatchEvent(new Event('fieldwork:resume-file'));
}

export async function saveResumeFile(file) {
  if (!file) return null;
  if (file.size > MAX_RESUME_BYTES) throw new Error('That file is over 4 MB. Export a smaller PDF.');
  if (!/\.(pdf|docx?)$/i.test(file.name)) throw new Error('Use a PDF or Word file.');
  const item = { name: file.name.slice(0, 120), type: file.type || 'application/pdf', size: file.size, savedAt: new Date().toISOString(), bytes: new Uint8Array(await file.arrayBuffer()) };
  await putResumeFile(item);
  return item;
}

/** Remove it from this browser. `removed` (its savedAt) means the student removed it, so it leaves their account too. */
export async function clearResumeFile({ removed = '' } = {}) {
  try {
    await tx('readwrite', (s) => s.delete(KEY));
  } catch {
    /* nothing stored */
  }
  cache = null;
  window.dispatchEvent(new CustomEvent('fieldwork:resume-file', { detail: { removed } }));
}

const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** A small card: the file with View / Replace / Remove, or an Upload button. */
export function resumeFileCard({ onSaved } = {}) {
  const card = el('div', null, 'resume-file');
  const input = Object.assign(el('input'), { type: 'file', accept: '.pdf,.doc,.docx,application/pdf' });
  input.className = 'visually-hidden';
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const saved = await saveResumeFile(f);
      toast(`Saved ${saved.name}. It’s attached to emails you send from Internium.`);
      onSaved?.(saved, f);
    } catch (e) {
      toast(e.message);
    }
  });
  const paint = async () => {
    const f = await getResumeFile();
    const pick = (text, cls) => {
      const l = el('label', null, cls);
      l.append(icon('upload'), el('span', text));
      l.tabIndex = 0;
      l.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.click()));
      l.addEventListener('click', (e) => (e.preventDefault(), input.click()));
      return l;
    };
    if (!f) {
      card.classList.remove('has');
      card.replaceChildren(input, el('div', null, 'rf-icon'), el('div', null, 'rf-text'), pick('Upload your résumé (PDF)', 'button small'));
      card.children[1].append(icon('file'));
      card.children[2].append(el('strong', 'No résumé file yet'), el('span', 'Add your PDF once. Internium attaches it for you.', 'fine'));
      return;
    }
    card.classList.add('has');
    const view = el('button', null, 'button small ghost');
    view.type = 'button';
    view.append(el('span', 'View'));
    view.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([f.bytes], { type: f.type }));
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
    const remove = el('button', 'Remove', 'link-button danger');
    remove.type = 'button';
    remove.addEventListener('click', async () => {
      if (!confirm(`Remove ${f.name} from Internium?`)) return;
      await clearResumeFile({ removed: f.savedAt });
    });
    const actions = el('div', null, 'rf-actions');
    actions.append(view, pick('Replace', 'button small ghost'), remove);
    const text = el('div', null, 'rf-text');
    text.append(el('strong', f.name), el('span', `${kb(f.size)} · added ${new Date(f.savedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`, 'fine'));
    const ic = el('div', null, 'rf-icon');
    ic.append(icon('file'));
    card.replaceChildren(input, ic, text, actions);
  };
  card.paint = paint;
  cards.add(card);
  paint();
  return card;
}
