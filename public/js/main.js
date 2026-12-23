import { paintAvatar } from './photo.js';
import { $, el, toast, closeOnBackdrop } from './ui.js';
import { subscribe, getState, initAccounts, onSyncError } from './store.js';
import { initDiscover, setSearchAvailability, presetType, searchFromAddress } from './discover.js';
import { setVoiceConfig } from './voice.js';
import { initSaved, renderSaved } from './saved.js';
import { initApplications, renderBoard } from './applications.js';
import { initProfile, renderProfile, renderAccountButton, signInDialog } from './profile.js';
import { initPro, refreshStatus, planLabel, isPro, creditsLeft, proStatus } from './pro.js';
import { renderHome } from './home.js';
import { showStudio, resumePendingScout } from './studio.js';
import { showCampus, paintCampusNav } from './campus.js';
import { showRoadmap } from './roadmap.js';
import { hydrateIcons } from './icons.js';
import { mountBrandMarks } from './brand.js';
import { mountNavMarker, mountSaveFlight, mountSpotlight } from './motion.js';
import { showApplications } from './workspace.js';
import { initGmail } from './gmail.js';
import { initBilling, showPlans } from './billing.js';
import { inApp } from './platform.js';
import { mountOffer } from './offer.js';
import { initFeedback } from './feedback.js';
import { countVisit, notePage, setSignedIn } from './visit.js';
import { mountShell, paintShell } from './shell.js';

const VIEWS = ['home', 'discover', 'saved', 'applications', 'roadmap', 'ai', 'campus', 'plans', 'profile'];
const TITLES = { home: 'Home', discover: 'Discover', saved: 'Saved', applications: 'Applications', roadmap: 'Roadmap', ai: 'AI Studio', connect: 'Connect', campus: 'Campus', plans: 'Plans', profile: 'Profile' };
const HOME_TITLE = document.title; // the title search engines see, set in index.html
let proReady = false;
let lastView = null;

/** "#ai/resume" -> { view: 'ai', sub: 'resume' } */
function route() {
  const [view, sub = ''] = location.hash.replace('#', '').split('/');
  if (view === 'plans' && inApp()) return { view: 'profile', sub: '' }; // the app sells nothing
  return VIEWS.includes(view) ? { view, sub } : { view: 'home', sub: '' };
}

function show() {
  const { view, sub } = route();
  for (const section of document.querySelectorAll('main > .view')) section.hidden = section.dataset.view !== view;
  // Connect lives in AI Studio but has its own tab.
  const tab = view === 'ai' && sub === 'connect' ? 'connect' : view;
  document.body.dataset.view = view;
  document.body.dataset.tab = tab;
  for (const link of document.querySelectorAll('a[data-view]')) {
    if (link.dataset.view === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = view === 'home' ? HOME_TITLE : `${TITLES[tab]} · Internium`;
  if (view === 'home') renderHome();
  if (view === 'ai') showStudio(sub);
  if (view === 'campus') showCampus(sub);
  if (view === 'roadmap') showRoadmap();
  if (view === 'applications') showApplications(sub);
  if (view === 'plans') showPlans(sub);
  if ((view === 'plans' || view === 'ai') && proReady) refreshStatus();
  paintShell(getState());
}

function renderMe() {
  const { profile, user } = getState();
  const name = profile.name || (user?.email ? user.email.split('@')[0] : '');
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  for (const id of ['me-avatar', 'top-avatar']) paintAvatar($(id), { photo: profile.photo, initial });
  $('me-name').textContent = name || 'Your profile';
  $('me-plan').textContent = planLabel();
  // Members get a silver ring on their avatar.
  for (const id of ['me-avatar', 'top-avatar']) $(id).classList.toggle('member', isPro());
  paintCredits();
}

/** The credits gauge at the foot of the desktop rail: Pro only, a thin gold ring and the number left. */
function paintCredits() {
  const link = $('rail-credits');
  const left = creditsLeft();
  if (!link) return;
  link.hidden = !isPro() || left === null;
  if (link.hidden) return;
  const st = proStatus();
  const cap = st.pilot?.cap || (st.trial ? 150 : st.pass ? 300 : st.plan === 'preview' ? 500 : 1000);
  const of = Math.max(cap, left);
  const words = `${left.toLocaleString()} of ${of.toLocaleString()} AI credits left`;
  link.style.setProperty('--p', String(Math.round((left / of) * 100)));
  $('rail-credits-text').textContent = left >= 1000 ? `${Math.floor(left / 100) / 10}k` : String(left);
  link.setAttribute('aria-label', words);
  link.title = words;
}

function renderAll() {
  renderSaved();
  renderBoard();
  renderProfile();
  renderAccountButton();
  renderMe();
  paintShell(getState());
  if (route().view === 'home') renderHome();
}

async function start() {
  initFeedback();
  // The phone app has no /resume-check page: its links open the tool inside the app.
  if (inApp()) for (const a of document.querySelectorAll('a[href="/resume-check"]')) a.href = '#ai/resume';
  hydrateIcons();
  mountBrandMarks();
  mountOffer();
  countVisit();
  mountNavMarker();
  mountSaveFlight();
  mountSpotlight();
  mountShell();
  closeOnBackdrop($('dialog'));
  $('dialog-close').addEventListener('click', () => $('dialog').close());
  onSyncError(toast);
  subscribe(renderAll);
  // Tell the page when someone signs in or out.
  let who = null;
  subscribe((st) => {
    const id = st.user?.id || null;
    setSignedIn(!!id);
    if (id !== who) {
      who = id;
      window.dispatchEvent(new CustomEvent('fieldwork:account'));
    }
    paintCampusNav();
    maybeNudge(st);
  });

  initDiscover();
  initSaved();
  initApplications();
  initProfile();

  // Shortcut tiles (Home, AI Studio) that open Discover set to research or internships.
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) presetType(go.dataset.go);
  });

  // Supabase puts sign-in tokens in the URL hash; don't treat that as a view.
  if (/error_description=/.test(location.hash)) toast('That sign-in link has expired or was already used. Request a new one.');
  window.addEventListener('hashchange', () => {
    // Views fade and rise in by themselves (ds.css). No document view transition: in WebKit
    // (iPhone, Instagram's browser) it crashed the page going from Saved to Home.
    lastView = route().view;
    show();
    notePage();
    if (route().view !== 'discover') scrollTo({ top: 0 });
  });
  window.addEventListener('fieldwork:plan', renderMe);
  // Drafts from another device: redraw the open application, unless they're typing in it.
  window.addEventListener('fieldwork:synced', (e) => {
    const typing = document.activeElement?.matches?.('textarea, input');
    if (route().view === 'applications' && e.detail.includes('assist') && !typing) showApplications(route().sub);
  });
  lastView = route().view;
  show();
  renderAll();
  try {
    const notice = sessionStorage.getItem('fieldwork-notice');
    sessionStorage.removeItem('fieldwork-notice');
    if (notice) toast(notice);
  } catch {
    /* storage blocked */
  }

  let config = {};
  try {
    config = await fetch('/api/config').then((r) => r.json());
    setSearchAvailability(config);
    searchFromAddress();
  } catch {
    $('status').textContent = 'Couldn’t reach the server. Check your connection and refresh.';
  }
  const wasSignedIn = /access_token=/.test(location.hash);
  proReady = !!config.pro?.ai;
  initGmail(config.gmail);
  setVoiceConfig({ voice: !!config.voice, naturalVoice: !!config.naturalVoice, voiceTranscribe: !!config.voiceTranscribe });
  initBilling(config.pro?.checkout);
  window.dispatchEvent(new Event('fieldwork:config'));
  await initPro(config.pro);
  await initAccounts(config.accounts, {
    onMoved: (n) => toast(`Moved ${n} item${n === 1 ? '' : 's'} from this browser into your account.`),
  });
  if (wasSignedIn || /access_token=|error_description=/.test(location.hash)) {
    history.replaceState(null, '', location.pathname + '#home');
    show();
    if (wasSignedIn && getState().user) toast(`Signed in as ${getState().user.email}.`);
  }
  if (proReady && getState().user) await refreshStatus();
  renderMe();
  resumePendingScout();
  // Signing in or out without leaving the page: show the right plan, and run a search that was waiting.
  window.addEventListener('fieldwork:account', async () => {
    if (proReady) await refreshStatus();
    resumePendingScout();
  });
}

// A gentle nudge, once: a guest with a few saved items is told signing in keeps them.
const NUDGE_KEY = 'fieldwork-signin-nudged';
function maybeNudge(st) {
  if (!st.accounts || st.user || st.saved.length + st.applications.length < 3 || $('signin-nudge')) return;
  try {
    if (localStorage.getItem(NUDGE_KEY)) return;
    localStorage.setItem(NUDGE_KEY, '1');
  } catch {
    return;
  }
  const box = el('aside', null, 'signin-nudge card-surface');
  box.id = 'signin-nudge';
  box.setAttribute('role', 'status');
  const text = el('p', 'Your saved items live only in this browser. Sign in to keep them on every device — it’s free.');
  const yes = el('button', 'Sign in', 'button small');
  const no = el('button', 'Not now', 'button ghost small');
  yes.type = no.type = 'button';
  yes.addEventListener('click', () => {
    box.remove();
    signInDialog({ why: 'Keep your saved items and applications on every device. Anything saved in this browser moves into your account.' });
  });
  no.addEventListener('click', () => box.remove());
  const actions = el('div', null, 'row-actions');
  actions.append(yes, no);
  box.append(text, actions);
  document.body.append(box);
}

start();
