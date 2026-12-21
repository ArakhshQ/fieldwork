// Voice: a full-screen listening view in Internium's dark blue.
//  - Voice search greets the student (by first name when we know it), asks what they're looking
//    for, listens, and turns what they said into a search.
//  - Talk with the coach (Pro) is a hands-free conversation: listen, answer out loud, listen again.
//
// Speech-to-text is the browser's own (Web Speech API) where it works: in Chrome, Edge and Safari
// the browser's maker turns the speech into text, and Internium receives only the text. Where it
// doesn't (Firefox has none; Brave, Opera and others report "network"; some networks block it), the
// page records the sentence and the server turns it into text (lib/transcribe.mjs), and the browser
// remembers to do that from then on. Internium's own lines are
// spoken in a natural voice (ElevenLabs, through /api/voice/speak) when that's switched on, and
// in the browser's built-in voice otherwise. Free accounts get one voice search and the faster
// voice; Pro has unlimited voice search, the better voice and the spoken coach.
import { el, toast } from './ui.js';
import { icon } from './icons.js';
import { getState } from './store.js';
import { isPro, proHeaders } from './pro.js';
import { inApp } from './platform.js';
import { noteTool, outcome } from './visit.js';
import { pickVoice } from './browser-voice.js';

const Recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;
let config = { voice: false, naturalVoice: false, voiceTranscribe: false };
export const setVoiceConfig = (c) => {
  config = { ...config, ...c };
  window.dispatchEvent(new Event('fieldwork:voice-config'));
};

// The browser's speech recognition failed here before, so go straight to recording (kept on this device).
const ENGINE_KEY = 'fieldwork-voice-engine';
const canRecord = () => !!(config.voiceTranscribe && navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const remembered = () => {
  try {
    return localStorage.getItem(ENGINE_KEY) === 'server';
  } catch {
    return false;
  }
};
/** 'browser' (the browser turns speech into text), 'server' (we record and the server does), or '' (neither). */
export const voiceEngine = () => (Recognition() && !(remembered() && canRecord()) ? 'browser' : canRecord() ? 'server' : '');
const useServer = () => {
  try {
    localStorage.setItem(ENGINE_KEY, 'server');
  } catch {
    /* storage blocked: it switches again next time */
  }
};

/** Voice needs a way to hear (the browser's speech recognition, or recording) and the AI switched on. */
export const voiceAvailable = () => !!voiceEngine() && !!config.voice && !inApp();

/** Tells the server log that voice failed, and why (no words, nothing about the person). */
export function reportVoice(code, engine, step = '') {
  try {
    fetch('/api/voice/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, engine, step }), keepalive: true }).catch(() => {});
  } catch {
    /* never mind */
  }
}

/** The student's first name, when we know it ('' otherwise). */
export function firstName() {
  const { profile = {}, user } = getState();
  const full = profile.name || user?.user_metadata?.full_name || user?.user_metadata?.name || '';
  const first = String(full).trim().split(/\s+/)[0] || '';
  return /^[\p{L}][\p{L}'’-]{0,29}$/u.test(first) ? first : '';
}
const hi = () => (firstName() ? `Hi ${firstName()}!` : 'Hi there!');

const PROMPTS = {
  scout: {
    greet: () => `${hi()} What kind of internship are you looking for today, and where should I look?`,
    say: 'What kind of internship, and where should I look?',
    tryFree: 'Try: “Paid marketing internships in Los Angeles this summer.”',
    tryPro: 'Try: “Biotech in Boston and Providence, within 25 miles, for summer.”',
  },
  internships: {
    greet: () => `${hi()} What internship are you looking for today?`,
    say: 'What internship are you looking for, and where?',
    tryFree: 'Try: “Remote software engineering internships for next summer.”',
    tryPro: 'Try: “Paid finance internships in New York for juniors.”',
  },
  research: {
    greet: () => `${hi()} What would you like to research? Tell me the field, and where if it matters.`,
    say: 'What would you like to research, and where?',
    tryFree: 'Try: “Marine biology research in Florida this summer.”',
    tryPro: 'Try: “Neuroscience labs near Boston that take undergraduates.”',
  },
};

const usedKey = () => `fieldwork-voice-used:${getState().user?.id || ''}`;
export const voiceFreeUsed = () => freeUsed();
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

// ---- Speaking ------------------------------------------------------------------------------

const player = typeof Audio === 'function' ? new Audio() : null;
// A tiny silent clip: playing it during the tap lets later spoken lines play (Safari's rule).
const SILENT = 'data:audio/wav;base64,UklGRjQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YRAAAACAgICAgICAgICAgICAgICA';
/** Call from the tap that opens voice, before anything async. */
export function unlockAudio() {
  if (!player) return;
  try {
    player.src = SILENT;
    player.play().catch(() => {});
  } catch {
    /* nothing to unlock */
  }
}

let turn = 0; // each new line or stop cancels the one before
let ending = null;
export function stopSpeaking() {
  turn += 1;
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* no speech engine */
  }
  if (player) player.pause();
  ending?.();
  ending = null;
}

function playBlob(blob, mine) {
  return new Promise((resolve) => {
    if (!player || mine !== turn) return resolve(false);
    const url = URL.createObjectURL(blob);
    const done = (ok) => {
      player.onended = player.onerror = null;
      ending = null;
      URL.revokeObjectURL(url);
      resolve(ok);
    };
    ending = () => done(true);
    player.onended = () => done(true);
    player.onerror = () => done(false);
    player.src = url;
    player.play().catch(() => done(false));
  });
}

/** Chrome loads its list of voices a moment after the page asks for it. */
async function browserVoices(synth) {
  const now = synth.getVoices();
  if (now.length || !synth.addEventListener) return now;
  return new Promise((resolve) => {
    const done = () => resolve(synth.getVoices());
    synth.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 800);
  });
}

async function browserSpeak(text, mine) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const voice = pickVoice(await browserVoices(synth).catch(() => []));
  await new Promise((resolve) => {
    if (mine !== turn) return resolve();
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = voice?.lang || 'en-US'; // Internium's lines are in English
      u.rate = 0.96;
      if (voice) u.voice = voice;
      const done = () => resolve();
      u.onend = done;
      u.onerror = done;
      synth.speak(u);
      setTimeout(done, Math.max(6000, text.length * 90)); // never wait forever on a silent speech engine
    } catch {
      resolve();
    }
  });
}

/**
 * Say a line out loud and resolve when it has finished (or was stopped). purpose 'coach' is a
 * spoken coach reply (Pro credits); 'prompt' is a short line. Falls back to the browser's voice.
 */
export async function say(text, { purpose = 'prompt' } = {}) {
  stopSpeaking();
  const mine = turn;
  if (config.naturalVoice) {
    try {
      const res = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: await proHeaders(),
        body: JSON.stringify({ text, purpose }),
        signal: AbortSignal.timeout(25000),
      });
      if (mine !== turn) return;
      if (res.ok) {
        const blob = await res.blob();
        if (mine !== turn) return;
        if (await playBlob(blob, mine)) return;
      }
    } catch {
      /* fall back to the browser's voice */
    }
  }
  if (mine === turn) await browserSpeak(text, mine);
}

// ---- Listening -----------------------------------------------------------------------------

// How long a quiet moment has to last before we take it that they've finished. People stop to think
// mid-sentence, so a short pause isn't the end, and a sentence that stops on "and", "in", "near"… gets
// longer still. "Done talking" always ends it straight away.
export const PAUSE_MS = 2200;
export const UNFINISHED_MS = 4200;
// How long we keep the microphone open while nothing has been said yet. Browsers give up after a few
// quiet seconds ("no-speech"); people need longer than that to start, so we listen again until this runs out.
export const START_MS = 25000;
const UNFINISHED = /(?:,|\b(?:and|or|but|so|because|in|near|around|at|for|to|with|without|of|on|from|about|like|the|a|an|my|some|any|this|that|which|who|where|i|i'm|i’m|um|uh|uhm|er|maybe|also|plus|then|than|more|less|very|really|just|kind|sort|looking|want|need))\s*$/i;
export const sounds = (text) => (UNFINISHED.test(String(text).trim()) ? 'unfinished' : 'finished');

/** Listen once; resolves with the final text ('' when nothing was heard). */
function listen(onPartial, onSound, { pause = PAUSE_MS, unfinished = UNFINISHED_MS, longest = 45000 } = {}) {
  return new Promise((resolve, reject) => {
    const Rec = Recognition();
    const r = new Rec();
    // Always English: the site is in English, and a browser set to another language either refuses
    // to start ("language-not-supported") or hears English as that language.
    r.lang = 'en-US';
    r.interimResults = true;
    // Keep the microphone open through pauses. We decide when they've finished, not the browser.
    r.continuous = true;
    r.maxAlternatives = 1;
    let banked = ''; // what earlier sessions heard (browsers end a session on their own now and then)
    let said = ''; // finished words in this session
    let partial = ''; // words still being recognised
    let failed = null;
    let ending = false;
    let settled = false;
    let quiet = null;
    const words = () => [banked, said, partial].map((s) => s.trim()).filter(Boolean).join(' ');
    const end = () => {
      if (ending) return;
      ending = true;
      clearTimeout(quiet);
      try {
        r.stop(); // onend follows, after any last words are final
      } catch {
        settle();
      }
    };
    const settle = () => {
      if (settled) return;
      settled = true;
      clearTimeout(quiet);
      clearTimeout(cap);
      if (failed && !['no-speech', 'aborted'].includes(failed)) reject(Object.assign(new Error(failed), { code: failed }));
      else resolve(words());
    };
    const waitForMore = () => {
      clearTimeout(quiet);
      const now = words();
      if (now) quiet = setTimeout(end, sounds(now) === 'unfinished' ? unfinished : pause);
    };
    r.onsoundstart = () => onSound(true);
    r.onspeechend = () => onSound(false);
    r.onresult = (e) => {
      said = '';
      partial = '';
      for (const res of e.results) (res.isFinal ? (said += res[0].transcript) : (partial += res[0].transcript));
      onPartial(words());
      waitForMore();
    };
    r.onerror = (e) => (failed = e.error);
    r.onend = () => {
      onSound(false);
      // The browser stopped by itself (a long pause, or its own time limit) but they haven't finished:
      // keep what we have and listen again.
      // Nothing said yet counts too: the browser gives up after a few quiet seconds, often just as
      // they are about to speak, so we open the microphone again instead of saying "try again".
      const quietStop = !failed || failed === 'no-speech' || failed === 'aborted';
      const patient = words() ? Date.now() < deadline : Date.now() < startBy && restarts < 12;
      const keepGoing = !ending && !settled && quietStop && patient;
      if (keepGoing) {
        restarts += 1;
        banked = [banked, said, partial].map((s) => s.trim()).filter(Boolean).join(' ');
        said = partial = '';
        failed = null;
        try {
          r.start();
          waitForMore();
          return;
        } catch {
          /* couldn't restart: use what we heard */
        }
      }
      settle();
    };
    const deadline = Date.now() + longest;
    const startBy = Date.now() + START_MS;
    let restarts = 0;
    const cap = setTimeout(end, longest);
    listen.stop = end;
    listen.abort = () => {
      ending = true;
      try {
        r.abort();
      } catch {
        settle();
      }
    };
    r.start();
  });
}

// When the browser's own recognition can't work, record instead. These failures mean "this browser or
// network can't do it", not "the student did something wrong".
const SWITCH = new Set(['network', 'service-not-allowed', 'language-not-supported', 'bad-grammar', 'phrases-not-supported']);

/** Record one sentence and have the server write it down. Resolves with the text ('' if nothing was said). */
export function record(onPartial, onSound, { pause = PAUSE_MS, longest = 45000, onUpload = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    let stream = null;
    let rec = null;
    let audioCtx = null;
    let timer = null;
    let ending = false;
    let cancelled = false;
    let heard = false;
    let loud = false;
    let lastLoud = 0;
    let floor = 0.008;
    const chunks = [];
    const started = Date.now();
    const cleanup = () => {
      clearInterval(timer);
      try {
        stream?.getTracks().forEach((t) => t.stop());
      } catch {
        /* already stopped */
      }
      try {
        audioCtx?.close();
      } catch {
        /* already closed */
      }
    };
    async function finish() {
      cleanup();
      onSound(false);
      if (cancelled || !heard || !chunks.length) return resolve('');
      const type = (rec?.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0];
      const blob = new Blob(chunks, { type });
      onUpload();
      try {
        const headers = { ...(await proHeaders()), 'Content-Type': type };
        const res = await fetch('/api/voice/transcribe', { method: 'POST', headers, body: blob, signal: AbortSignal.timeout(40000) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return reject(Object.assign(new Error(data.error || 'We couldn’t hear that clearly. Try again, or type your search.'), { code: data.code || 'transcribe_failed', server: true }));
        const text = String(data.text || '').trim();
        if (text) onPartial(text);
        resolve(text);
      } catch {
        reject(Object.assign(new Error('transcribe_network'), { code: 'transcribe_network' }));
      }
    }
    const end = () => {
      if (ending) return;
      ending = true;
      clearInterval(timer);
      try {
        if (rec && rec.state !== 'inactive') rec.stop(); // onstop → finish
        else if (rec || !stream) finish();
      } catch {
        finish();
      }
    };
    listen.stop = end;
    listen.abort = () => {
      cancelled = true;
      end();
    };
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .then((s) => {
        stream = s;
        if (ending) return finish();
        const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((t) => window.MediaRecorder.isTypeSupported?.(t)) || '';
        rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
        rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
        rec.onstop = finish;
        rec.start(250);
        // The level tells us when they start and stop talking.
        const Ctx = window.AudioContext || window.webkitAudioContext;
        let analyser = null;
        let buf = null;
        try {
          audioCtx = new Ctx();
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 1024;
          audioCtx.createMediaStreamSource(stream).connect(analyser);
          buf = new Float32Array(analyser.fftSize);
        } catch {
          analyser = null;
        }
        timer = setInterval(() => {
          const now = Date.now();
          let speaking;
          if (analyser) {
            analyser.getFloatTimeDomainData(buf);
            let sum = 0;
            for (const v of buf) sum += v * v;
            const level = Math.sqrt(sum / buf.length);
            // The room's own noise, learned in the first half second, but never so high that someone
            // already talking (as they are after a switch from the browser's recognition) counts as noise.
            if (now - started < 500) floor = Math.min(0.012, Math.max(floor, level));
            speaking = level > Math.max(0.02, floor * 2.6);
          } else speaking = now - started > 400; // no level meter: record until "Done talking" or the limit
          if (speaking) {
            heard = true;
            lastLoud = now;
            if (!loud) {
              loud = true;
              onSound(true);
              onPartial('…');
            }
          } else if (loud && now - lastLoud > 250) {
            loud = false;
            onSound(false);
          }
          if (analyser && heard && now - lastLoud > pause) end();
          else if (!heard && now - started > START_MS) end();
          else if (now - started > longest) end();
        }, 80);
      })
      .catch((e) => {
        cleanup();
        const name = e?.name || '';
        const code = name === 'NotAllowedError' || name === 'SecurityError' ? 'not-allowed' : name === 'NotReadableError' ? 'mic-busy' : 'audio-capture';
        reject(Object.assign(new Error(code), { code }));
      });
  });
}

const MIC_ERRORS = {
  'not-allowed': 'Microphone access is blocked. Allow it in your browser’s address bar. If you already did, your computer may be blocking this browser: on Windows, Settings → Privacy & security → Microphone; on a Mac, System Settings → Privacy & Security → Microphone. Or type instead.',
  'mic-busy': 'Another app is using your microphone. Close it (a call or a recorder), then try again, or type instead.',
  'service-not-allowed': 'Your browser doesn’t allow voice input here. Type instead.',
  'audio-capture': 'No microphone was found. Plug one in, or type instead.',
  network: 'Voice input needs an internet connection. Check it and try again.',
  transcribe_network: 'We couldn’t reach Internium. Check your connection and try again.',
  'language-not-supported': 'Your browser couldn’t start voice input in English. Type your search instead.',
};
/** What to show when listening failed; an unknown reason is named, so it can be reported. */
const micError = (code, rest) => MIC_ERRORS[code] || `Voice input stopped${code ? ` (${code})` : ''}. ${rest}`;
// Said, and shown, when nothing was heard: a few ways to ask again, so it doesn't sound like a machine.
// Fixed lines, so the natural voice makes each one once and the server keeps it.
export const AGAIN = [
  'Sorry, I missed that. Go ahead.',
  'I didn’t catch that. Could you say it once more?',
  'Could you try that again?',
  'One more time, a little louder?',
  'I’m listening. What are you looking for?',
  'Hmm, nothing came through. Try again?',
];
const again = () => AGAIN[Math.floor(Math.random() * AGAIN.length)];

// ---- The full-screen view ------------------------------------------------------------------

/** The dark blue view with the orb. Returns its parts; close() tears it down. */
function voiceView({ label, ask, hint = '', foot = '', className = '', panel = null }) {
  const dialog = el('dialog', null, `voice-overlay ${className}`.trim());
  dialog.setAttribute('aria-labelledby', 'voice-question');
  const closeBtn = el('button', null, 'voice-close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', label);
  closeBtn.append(icon('x'));
  const stage = el('div', null, 'voice-stage');
  const orb = el('div', null, 'voice-orb');
  orb.dataset.state = 'speaking';
  for (let i = 0; i < 3; i++) orb.append(el('span', null, 'voice-ring'));
  const core = el('span', null, 'voice-core');
  core.append(icon('mic'));
  orb.append(core);
  // A sound wave under the orb: still while Internium talks, moving while the student does.
  const wave = el('div', null, 'voice-wave');
  wave.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 21; i++) {
    const bar = el('span');
    bar.style.setProperty('--i', String(i));
    bar.style.setProperty('--h', String(Math.round(30 * Math.sin((Math.PI * (i + 1)) / 22))));
    wave.append(bar);
  }
  const kicker = el('p', 'Internium', 'voice-kicker');
  const question = el('h2', ask, 'voice-question');
  question.id = 'voice-question';
  const heard = el('p', '', 'voice-heard');
  heard.setAttribute('aria-live', 'polite');
  const hintEl = el('p', hint, 'voice-hint');
  hintEl.hidden = !hint;
  const result = el('div', null, 'voice-result');
  const actions = el('div', null, 'voice-actions');
  const words = el('div', null, 'voice-words');
  words.append(question, heard, hintEl, result);
  stage.append(orb, wave, kicker, words);
  dialog.append(closeBtn, stage, ...(panel ? [panel] : []), actions, el('p', foot, 'voice-foot'));
  document.body.append(dialog);
  dialog.showModal();
  document.documentElement.classList.add('voice-open');

  const view = {
    closed: false,
    orb,
    kicker,
    question,
    heard,
    hint: hintEl,
    result,
    actions,
    onClose: null,
    setState(state, text) {
      orb.dataset.state = state;
      kicker.textContent = text;
    },
    button(text, cls, fn) {
      const b = el('button', text, cls);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    },
    /** Listen once with the orb reacting to the voice. */
    async hear() {
      const onPartial = (t) => {
        heard.textContent = t === '…' ? '…' : t ? `“${t}”` : '';
        words.scrollTop = words.scrollHeight; // after a long answer, keep their words in sight
        orb.classList.remove('blip');
        void orb.offsetWidth; // restart the pulse for each new word
        orb.classList.add('blip');
      };
      const onSound = (on) => orb.classList.toggle('hearing', on);
      const viaServer = () => record(onPartial, onSound, { onUpload: () => view.setState('thinking', 'Writing down what you said…') });
      if (voiceEngine() === 'server') {
        try {
          return await viaServer();
        } catch (e) {
          reportVoice(e.code || 'unknown', 'server');
          throw e;
        }
      }
      try {
        return await listen(onPartial, onSound);
      } catch (e) {
        const code = e.code || 'unknown';
        // The browser can't turn speech into text here: record instead, now and from now on.
        if ((SWITCH.has(code) || !MIC_ERRORS[code]) && canRecord() && !view.closed) {
          reportVoice(code, 'browser', 'switched');
          useServer();
          view.setState('listening', 'Listening…');
          try {
            return await viaServer();
          } catch (e2) {
            reportVoice(e2.code || 'unknown', 'server');
            throw e2;
          }
        }
        reportVoice(code, 'browser');
        throw e;
      }
    },
    close({ keepVoice = false } = {}) {
      if (view.closed) return;
      view.closed = true;
      try {
        listen.abort?.();
      } catch {
        /* not listening */
      }
      if (!keepVoice) stopSpeaking();
      document.documentElement.classList.remove('voice-open');
      dialog.close();
      dialog.remove();
      view.onClose?.();
    },
  };
  closeBtn.addEventListener('click', () => view.close());
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    view.close();
  });
  return view;
}

// ---- Voice search --------------------------------------------------------------------------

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

async function understand(mode, transcript, followUp) {
  const p = getState().profile;
  const res = await fetch('/api/voice/parse', {
    method: 'POST',
    headers: await proHeaders(),
    body: JSON.stringify({ mode, transcript, followUp, home: { city: p.city || '', state: p.state || '' } }),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  noteTool(mode === 'scout' ? 'Voice: Local Scout' : 'Voice search', outcome(res.status, data.code));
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

const joinAnd = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
/** What Pro hears back before the search runs: "Got it. Biotech in Boston and Providence." */
function confirmLine(mode, s) {
  const what = mode === 'scout' ? s.field : s.q;
  const where = mode === 'scout' ? joinAnd((s.places || []).map((p) => p.city)) : s.city || s.state || (s.remote ? 'remote' : '');
  return `Got it. Searching ${what}${where ? (where === 'remote' ? ', remote' : ` in ${where}`) : ''}.`.slice(0, 190);
}

/** Open the listening view. onResult(search, { dropped }) runs the search. */
export function openVoice({ mode, onResult }) {
  if (!voiceAvailable()) return toast('Voice search works in Chrome, Edge and Safari. Type your search instead.');
  unlockAudio();
  const pro = isPro();
  const prompt = PROMPTS[mode] || PROMPTS.scout;
  const v = voiceView({
    label: 'Close voice search',
    ask: prompt.greet(),
    hint: pro ? prompt.tryPro : prompt.tryFree,
    foot: pro ? 'Pro: unlimited voice searches, one credit each.' : 'Free accounts get one voice search. Pro has unlimited voice search.',
  });
  let autoRun = null;
  let misses = 0;
  v.onClose = () => clearTimeout(autoRun);
  const fail = (message) => {
    v.setState('error', 'Let’s try that again');
    v.heard.textContent = message;
    v.actions.replaceChildren(v.button('Try again', 'button voice-primary', () => round(prompt.say, '', false)), v.button('Type instead', 'button ghost voice-ghost', () => v.close()));
  };

  async function round(ask, earlier, followUp) {
    if (v.closed) return;
    v.result.replaceChildren();
    v.actions.replaceChildren(v.button('Skip to talking', 'button ghost voice-ghost', () => stopSpeaking()));
    v.heard.textContent = '';
    v.question.textContent = ask;
    v.setState('speaking', 'Internium');
    await say(ask);
    if (v.closed) return;
    v.setState('listening', 'Listening…');
    v.hint.hidden = followUp;
    v.actions.replaceChildren(v.button('Done talking', 'button voice-primary', () => listen.stop?.()));
    let said = '';
    try {
      said = await v.hear();
    } catch (err) {
      return fail(err.server ? err.message : micError(err.code, 'Try again, or type your search.'));
    }
    if (v.closed) return;
    // Nothing heard: ask again out loud, twice, before stopping with buttons.
    if (!said) {
      if (misses < 2) {
        misses += 1;
        return round(again(), earlier, followUp);
      }
      return fail('We didn’t hear anything. Check that your microphone is on and allowed for this site, or type your search.');
    }
    misses = 0;
    v.heard.textContent = `“${said}”`;
    v.hint.hidden = true;
    v.setState('thinking', 'Got it. Setting up your search…');
    v.actions.replaceChildren();
    const transcript = `${earlier} ${said}`.trim();
    let data;
    try {
      data = await understand(mode, transcript, followUp);
    } catch (err) {
      if (err.code === 'voice_used') markUsed();
      return fail(err.message);
    }
    if (v.closed) return;
    if (data.missing?.length) return round(data.ask, transcript, true);
    if (data.free) markUsed();
    window.dispatchEvent(new Event('fieldwork:plan')); // credits or the free try changed
    v.setState('done', 'Here’s your search');
    v.question.textContent = 'Searching for this';
    v.result.replaceChildren(summary(mode, data.search));
    const dropped = data.dropped || [];
    if (dropped.length) {
      const first = data.search.places?.[0];
      v.result.append(
        el(
          'p',
          `Free searches cover one city at a time, so we’re searching ${first ? `${first.city}, ${first.state}` : 'the first city you said'}. Pro can search ${dropped.join(', ')} in the same search.`,
          'voice-reminder',
        ),
      );
    }
    // Pro hears what's about to run; the line keeps playing while the search starts.
    if (!data.free) say(confirmLine(mode, data.search));
    const go = () => {
      v.close({ keepVoice: true });
      onResult(data.search, { dropped, run: true });
      if (dropped.length) toast(`Searching ${data.search.places?.[0]?.city || 'one city'} only. Free searches cover one city at a time.`);
    };
    let left = dropped.length ? 6 : data.free ? 3 : 4;
    const now = v.button(`Search now (${left})`, 'button voice-primary', go);
    // Free: the try is spent, so 'not quite' means fixing it in the form. Pro can just say it again.
    const edit = v.button('Edit before searching', 'button ghost voice-ghost', () => {
      v.close();
      onResult(data.search, { dropped, run: false });
    });
    const again = v.button('Say it again', 'button ghost voice-ghost', () => {
      clearTimeout(autoRun);
      round(prompt.say, '', false);
    });
    v.actions.replaceChildren(now, ...(data.free ? [edit] : [again, edit]));
    now.focus();
    const tick = () => {
      left -= 1;
      if (left <= 0) return go();
      now.textContent = `Search now (${left})`;
      autoRun = setTimeout(tick, 1000);
    };
    autoRun = setTimeout(tick, 1000);
  }

  round(prompt.greet(), '', false);
}

// ---- Talk with the coach (Pro) -------------------------------------------------------------

/**
 * A spoken conversation. reply(text) sends what the student said to the coach and resolves with
 * the coach's answer (it also adds both to the chat). Ends when the student closes it.
 * show() is what they are working on (a draft, say): beside the conversation, or under it on a
 * phone, and repainted after each answer.
 */
export function openTalk({ returning = false, reply, greeting: line = '', foot = '', show = null }) {
  if (!voiceAvailable()) return toast('Talking with the coach works in Chrome, Edge and Safari. Type instead.');
  unlockAudio();
  const greeting = line
    ? line
    : returning
    ? `${firstName() ? `Welcome back, ${firstName()}.` : 'Welcome back.'} I'm listening. What would you like to talk about?`
    : `${hi()} I'm your Internium coach. What's on your mind today?`;
  const panel = show ? el('section', null, 'voice-panel') : null;
  const paintPanel = () => {
    if (!panel) return;
    const at = panel.scrollTop;
    panel.replaceChildren(show());
    panel.scrollTop = at;
  };
  if (panel) {
    panel.setAttribute('aria-label', 'What you’re working on');
    panel.tabIndex = 0; // so the keyboard can scroll it
    paintPanel();
  }
  const v = voiceView({
    label: 'End the conversation',
    ask: greeting,
    hint: 'Talk naturally. When you stop, your coach answers out loud.',
    foot: foot || 'Pro: each spoken answer uses a few credits. Everything you say also appears in your chat.',
    className: panel ? 'talk with-panel' : 'talk',
    panel,
  });
  let quiet = 0;
  const end = v.button('End conversation', 'button ghost voice-ghost', () => v.close());

  const pause = (message) => {
    v.setState('error', 'Paused');
    v.heard.textContent = message;
    v.actions.replaceChildren(v.button('Tap to talk', 'button voice-primary', () => turnOnce()), end);
  };

  async function speakLine(text, purpose) {
    v.setState('speaking', 'Coach');
    v.actions.replaceChildren(v.button('Skip', 'button ghost voice-ghost', () => stopSpeaking()), end);
    await say(text, { purpose });
  }

  async function turnOnce() {
    if (v.closed) return;
    v.setState('listening', 'Listening…');
    v.heard.textContent = '';
    v.actions.replaceChildren(v.button('Done talking', 'button voice-primary', () => listen.stop?.()), end);
    let said = '';
    try {
      said = await v.hear();
    } catch (err) {
      return pause(err.server ? err.message : micError(err.code, 'Tap to talk again.'));
    }
    if (v.closed) return;
    if (!said) {
      quiet += 1;
      if (quiet >= 2) return pause('I didn’t hear anything. Tap when you’re ready to talk.');
      return turnOnce();
    }
    quiet = 0;
    v.hint.hidden = true;
    v.heard.textContent = `“${said}”`;
    v.setState('thinking', 'Thinking…');
    v.actions.replaceChildren(end);
    let answer = '';
    try {
      answer = await reply(said);
    } catch (err) {
      if (v.closed) return;
      return pause(err.message || 'Your coach couldn’t answer. Tap to try again.');
    }
    if (v.closed) return;
    v.question.textContent = answer;
    v.heard.textContent = '';
    v.question.parentElement.scrollTop = 0;
    paintPanel();
    await speakLine(answer, 'coach');
    turnOnce();
  }

  (async () => {
    await speakLine(greeting, 'prompt');
    turnOnce();
  })();
  return v;
}
