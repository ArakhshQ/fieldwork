// The search box on Home: type it, tap a topic, or say it. Runs the free instant search on Discover,
// with no account. Local Scout (live, near the student) stays on the gold microphone for students who
// are signed in; for everyone else that microphone fills in this box.
import { $, el, toast } from './ui.js';
import { searchFor } from './discover.js';
import { noteTool } from './visit.js';

const TOPICS = [
  ['Marketing', 'marketing internships'],
  ['Software', 'software engineering internships'],
  ['Finance', 'finance internships'],
  ['Engineering', 'engineering internships'],
  ['Biology research', 'biology research'],
  ['Remote', 'remote internships'],
];

export function runHomeSearch(text) {
  const q = String(text || '').trim();
  if (q.length < 2) {
    $('home-q').focus();
    return toast('Type a field or a role first, like “marketing”.');
  }
  // Discover reads the kind, the place and the season out of the words.
  searchFor({ q, type: 'all', city: '', state: '', typeOnce: true });
}

export function buildHomeSearch() {
  const form = $('home-search');
  if (!form || form.dataset.built) return;
  form.dataset.built = '1';
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    noteTool('Home search');
    $('home-q').blur(); // closes the phone's keyboard, so the results can be seen
    runHomeSearch($('home-q').value);
  });
  $('home-topics').replaceChildren(
    ...TOPICS.map(([label, q]) => {
      const b = el('button', label, 'chip');
      b.type = 'button';
      b.addEventListener('click', () => {
        noteTool('Home topic');
        $('home-q').value = q;
        runHomeSearch(q);
      });
      return b;
    }),
  );
}

const Recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;
/** The browser can turn speech into text by itself (Chrome, Edge, Safari; not inside Instagram). */
export const canDictate = () => !!Recognition();

let listening = null;
/**
 * Say it instead of typing it: the words appear in the box and the search runs when they stop talking.
 * `onState(true|false)` says whether it's listening. A second tap stops it.
 */
export function dictate(onState) {
  if (listening) return listening.stop();
  const box = $('home-q');
  const r = new (Recognition())();
  r.lang = 'en-US';
  r.interimResults = true;
  r.continuous = false;
  let heard = '';
  let failed = '';
  r.onresult = (e) => {
    heard = [...e.results].map((x) => x[0].transcript).join(' ').trim();
    box.value = heard.slice(0, 200);
  };
  r.onerror = (e) => (failed = e.error || 'error');
  r.onend = () => {
    listening = null;
    onState(false);
    if (heard) {
      noteTool('Home voice search');
      return runHomeSearch(heard);
    }
    if (failed === 'aborted') return;
    if (failed && failed !== 'no-speech') noteTool('Home voice search', 'failed');
    box.focus();
    toast(failed === 'not-allowed' ? 'The microphone is blocked in this browser. Type it here instead.' : 'Didn’t catch that. Try again, or type it here.');
  };
  try {
    r.start();
    listening = r;
    onState(true);
  } catch {
    listening = null;
    onState(false);
    box.focus();
  }
}
