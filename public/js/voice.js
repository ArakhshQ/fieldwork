// Voice search: a full-screen listening view in Internium's dark blue. It asks the student a
// short question out loud, listens, and turns what they said into a search.
//
// Speech-to-text is the browser's own (Web Speech API): in Chrome and Edge the browser's maker
// turns the speech into text, and Internium receives only the text. The server (/api/voice/parse)
// understands it. Free accounts get one voice search; Pro is unlimited (one credit each).
import { el, toast } from './ui.js';
import { icon } from './icons.js';
import { getState } from './store.js';
import { isPro, proHeaders } from './pro.js';
import { inApp } from './platform.js';

const Recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;
let config = { voice: false };
export const setVoiceConfig = (c) => {
  config = { ...config, ...c };
  window.dispatchEvent(new Event('fieldwork:voice-config'));
};

/** Voice needs the browser's speech recognition (Chrome, Edge, Safari) and the AI switched on. */
export const voiceAvailable = () => !!Recognition() && !!config.voice && !inApp();

const PROMPTS = {
  scout: {
    say: 'Where should we look, and what kind of internship?',
    tryFree: 'Try: “Paid marketing internships in Los Angeles this summer.”',
    tryPro: 'Try: “Biotech in Boston and Providence, within 25 miles, for summer.”',
  },
  internships: {
    say: 'What internship are you looking for, and where?',
    tryFree: 'Try: “Remote software engineering internships for next summer.”',
    tryPro: 'Try: “Paid finance internships in New York for juniors.”',
  },
  research: {
    say: 'What would you like to research, and where?',
    tryFree: 'Try: “Marine biology research in Florida this summer.”',
    tryPro: 'Try: “Neuroscience labs near Boston that take undergraduates.”',
  },
};

const usedKey = () => `fieldwork-voice-used:${getState().user?.id || ''}`;
const freeUsed = () => {
  try {
    return !!getState().user && localStorage.getItem(usedKey()) === '1';
  } catch {
    return false;
  }
};
const markUsed = () => {
  try {
    localStorage.setItem(usedKey(), '1');
  } catch {
    /* storage blocked */
  }
};

/** A round microphone button that opens voice search. Hidden where voice can't work. */
export function voiceButton({ mode, onResult, onNeedSignIn, label = 'Search by voice', className = '' }) {
  const b = el('button', null, `voice-button ${className}`.trim());
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(icon('mic'), el('span', 'Voice', 'voice-button-text'));
  const paint = () => {
    b.hidden = !voiceAvailable();
    b.classList.toggle('used', !isPro() && freeUsed());
  };
  for (const e of ['fieldwork:voice-config', 'fieldwork:plan', 'fieldwork:account']) window.addEventListener(e, paint);
  paint();
  b.addEventListener('click', () => {
    if (!getState().user) return onNeedSignIn?.();
    if (!isPro() && freeUsed()) return toast('You’ve used your free voice search. Type your search, or go Pro for unlimited voice search.');
    openVoice({ mode: typeof mode === 'function' ? mode() : mode, onResult });
  });
  return b;
}

function speak(text) {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    if (!synth) return resolve();
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = navigator.language || 'en-US';
      u.rate = 1.02;
      const voice = synth.getVoices().find((v) => /en[-_]US/i.test(v.lang) && /natural|samantha|google us|aria|jenny/i.test(v.name)) || synth.getVoices().find((v) => /^en/i.test(v.lang));
      if (voice) u.voice = voice;
      const done = () => resolve();
      u.onend = done;
      u.onerror = done;
      synth.speak(u);
      setTimeout(done, 6000); // never wait forever on a silent speech engine
    } catch {
      resolve();
    }
  });
}

/** Listen once; resolves with the final text ('' when nothing was heard). */
function listen(onPartial, onSound) {
  return new Promise((resolve, reject) => {
    const Rec = Recognition();
    const r = new Rec();
    r.lang = navigator.language || 'en-US';
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let text = '';
    let failed = null;
    r.onsoundstart = () => onSound(true);
    r.onspeechend = () => onSound(false);
    r.onresult = (e) => {
      let finalText = '';
      let partial = '';
      for (const res of e.results) (res.isFinal ? (finalText += res[0].transcript) : (partial += res[0].transcript));
      text = (finalText || text).trim();
      onPartial((finalText + partial).trim());
    };
    r.onerror = (e) => (failed = e.error);
    r.onend = () => {
      clearTimeout(cap);
      if (failed && failed !== 'no-speech' && failed !== 'aborted') reject(Object.assign(new Error(failed), { code: failed }));
      else resolve(text);
    };
    const cap = setTimeout(() => r.stop(), 20000);
    listen.stop = () => r.stop();
    listen.abort = () => r.abort();
    r.start();
  });
}

const MIC_ERRORS = {
  'not-allowed': 'Microphone access is blocked. Allow it in your browser’s address bar, or type your search.',
  'service-not-allowed': 'Your browser doesn’t allow voice input here. Type your search instead.',
  'audio-capture': 'No microphone was found. Plug one in, or type your search.',
  network: 'Voice input needs an internet connection. Check it and try again.',
};

async function understand(mode, transcript, followUp) {
  const p = getState().profile;
  const res = await fetch('/api/voice/parse', {
    method: 'POST',
    headers: await proHeaders(),
    body: JSON.stringify({ mode, transcript, followUp, home: { city: p.city || '', state: p.state || '' } }),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'We couldn’t understand that. Try again, or type your search.'), { code: data.code });
  return data;
}

/** The chips that show what we understood. */
function summary(mode, s) {
  const chips = [];
  if (mode === 'scout') {
    chips.push(s.field);
    chips.push(...(s.places || []).map((p) => `${p.city}, ${p.state}`));
    chips.push(`within ${s.radius} mi`);
  } else {
    chips.push(s.q, s.type === 'research' ? 'Research' : s.type === 'all' ? 'Research and internships' : 'Internships');
    if (s.city) chips.push(`${s.city}, ${s.state}${s.radius ? ` · ${s.radius} mi` : ''}`);
    else if (s.state) chips.push(s.state);
  }
  if (s.season) chips.push(s.season);
  if (s.level) chips.push(s.level);
  if (s.paidOnly || s.paid) chips.push('Paid only');
  if (s.remote) chips.push('Remote OK');
  const row = el('ul', null, 'voice-chips');
  for (const c of chips.filter(Boolean)) row.append(el('li', c));
  return row;
}

/** Open the listening view. onResult(search, { dropped }) runs the search. */
export function openVoice({ mode, onResult }) {
  if (!voiceAvailable()) return toast('Voice search works in Chrome, Edge and Safari. Type your search instead.');
  const pro = isPro();
  const prompt = PROMPTS[mode] || PROMPTS.scout;
  const dialog = el('dialog', null, 'voice-overlay');
  dialog.setAttribute('aria-labelledby', 'voice-question');
  const close = el('button', null, 'voice-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close voice search');
  close.append(icon('x'));
  const stage = el('div', null, 'voice-stage');
  const orb = el('div', null, 'voice-orb');
  orb.dataset.state = 'speaking';
  for (let i = 0; i < 3; i++) orb.append(el('span', null, 'voice-ring'));
  const core = el('span', null, 'voice-core');
  core.append(icon('mic'));
  orb.append(core);
  const kicker = el('p', 'Internium', 'voice-kicker');
  const question = el('h2', prompt.say, 'voice-question');
  question.id = 'voice-question';
  const heard = el('p', '', 'voice-heard');
  heard.setAttribute('aria-live', 'polite');
  const hint = el('p', pro ? prompt.tryPro : prompt.tryFree, 'voice-hint');
  const result = el('div', null, 'voice-result');
  const actions = el('div', null, 'voice-actions');
  const note = el('p', pro ? 'Pro: unlimited voice searches, one credit each.' : 'Free accounts get one voice search. Pro has unlimited voice search.', 'voice-foot');
  stage.append(orb, kicker, question, heard, hint, result, actions);
  dialog.append(close, stage, note);
  document.body.append(dialog);
  dialog.showModal();
  document.documentElement.classList.add('voice-open');

  let closed = false;
  let autoRun = null;
  const finish = () => {
    if (closed) return;
    closed = true;
    clearTimeout(autoRun);
    try {
      listen.abort?.();
      window.speechSynthesis?.cancel();
    } catch {
      /* nothing to stop */
    }
    document.documentElement.classList.remove('voice-open');
    dialog.close();
    dialog.remove();
  };
  close.addEventListener('click', finish);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    finish();
  });

  const setState = (state, label) => {
    orb.dataset.state = state;
    kicker.textContent = label;
  };
  const button = (text, cls, fn) => {
    const b = el('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  const fail = (message) => {
    setState('error', 'Let’s try that again');
    heard.textContent = message;
    actions.replaceChildren(button('Try again', 'button voice-primary', () => round(prompt.say, '', false)), button('Type instead', 'button ghost voice-ghost', finish));
  };

  async function round(ask, earlier, followUp) {
    if (closed) return;
    result.replaceChildren();
    actions.replaceChildren();
    heard.textContent = '';
    question.textContent = ask;
    setState('speaking', 'Internium');
    await speak(ask);
    if (closed) return;
    setState('listening', 'Listening…');
    hint.hidden = followUp;
    actions.replaceChildren(button('Done talking', 'button voice-primary', () => listen.stop?.()));
    let said = '';
    try {
      said = await listen(
        (t) => {
          heard.textContent = t ? `“${t}”` : '';
          orb.classList.remove('blip');
          void orb.offsetWidth; // restart the pulse for each new word
          orb.classList.add('blip');
        },
        (on) => orb.classList.toggle('hearing', on),
      );
    } catch (err) {
      return fail(MIC_ERRORS[err.code] || 'Voice input stopped. Try again, or type your search.');
    }
    if (closed) return;
    if (!said) return fail('We didn’t hear anything. Speak after the question, a little closer to the microphone.');
    heard.textContent = `“${said}”`;
    hint.hidden = true;
    setState('thinking', 'Got it. Setting up your search…');
    actions.replaceChildren();
    const transcript = `${earlier} ${said}`.trim();
    let data;
    try {
      data = await understand(mode, transcript, followUp);
    } catch (err) {
      if (err.code === 'voice_used') markUsed();
      return fail(err.message);
    }
    if (closed) return;
    if (data.missing?.length) return round(data.ask, transcript, true);
    if (data.free) markUsed();
    window.dispatchEvent(new Event('fieldwork:plan')); // credits or the free try changed
    setState('done', 'Here’s your search');
    question.textContent = 'Searching for this';
    result.replaceChildren(summary(mode, data.search));
    const dropped = data.dropped || [];
    if (dropped.length) {
      const first = data.search.places?.[0];
      result.append(
        el(
          'p',
          `Free searches cover one city at a time, so we’re searching ${first ? `${first.city}, ${first.state}` : 'the first city you said'}. Pro can search ${dropped.join(', ')} in the same search.`,
          'voice-reminder',
        ),
      );
    }
    const go = () => {
      finish();
      onResult(data.search, { dropped, run: true });
      if (dropped.length) toast(`Searching ${data.search.places?.[0]?.city || 'one city'} only. Free searches cover one city at a time.`);
    };
    let left = dropped.length ? 6 : 3;
    const now = button(`Search now (${left})`, 'button voice-primary', go);
    // Free: the try is spent, so 'not quite' means fixing it in the form. Pro can just say it again.
    const edit = button('Edit before searching', 'button ghost voice-ghost', () => {
      finish();
      onResult(data.search, { dropped, run: false });
    });
    const again = button('Say it again', 'button ghost voice-ghost', () => {
      clearTimeout(autoRun);
      round(prompt.say, '', false);
    });
    actions.replaceChildren(now, ...(data.free ? [edit] : [again, edit]));
    now.focus();
    const tick = () => {
      left -= 1;
      if (left <= 0) return go();
      now.textContent = `Search now (${left})`;
      autoRun = setTimeout(tick, 1000);
    };
    autoRun = setTimeout(tick, 1000);
  }

  round(prompt.say, '', false);
}
