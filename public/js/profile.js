// Profile form and account sign-in.
import { $, el, toast, openDialog, closeDialog, fillStateSelect } from './ui.js';
import { resumeFileCard, getResumeFile } from './resume-file.js';
import { onlyInThisBrowser } from './private-data.js';
import { noteTool } from './visit.js';
import {
  getState, saveProfile, deleteWorkspace, deleteAccount, signInWithGoogle, signInWithGoogleToken, signOut, saveEverything, getResume, setResume,
  accountsSettled, whenAccountsSettle, signUpWithEmail, signInWithEmail, verifyEmailCode, resendSignupCode, sendPasswordReset, setPassword,
} from './store.js';
import { squarePhoto, paintAvatar } from './photo.js';
import { canUseGoogleButton, renderGoogleButton } from './google-signin.js';
import { inAppBrowser } from './in-app-browser.js';

const initialOf = (profile, user) =>
  ((profile.name || (user?.email ? user.email.split('@')[0] : '') || '?').trim().charAt(0) || '?').toUpperCase();

export function renderProfile() {
  const { profile, user, accounts } = getState();
  const form = $('profile-form');
  for (const field of form.elements) {
    if (!field.name || document.activeElement === field) continue;
    field.value = profile[field.name] || '';
  }
  if (document.activeElement !== $('resume')) $('resume').value = getResume();
  $('profile-where').textContent = user
    ? 'Your profile syncs to every device where you sign in.'
    : accounts
      ? 'Saved on this device. Sign in to keep it in sync everywhere.'
      : 'Saved on this device.';
  $('clear-data').textContent = user ? 'Delete my saved data' : 'Delete my workspace';

  const initial = initialOf(profile, user);
  paintAvatar($('photo-preview'), { photo: profile.photo, initial });
  $('photo-pick').textContent = profile.photo ? 'Change photo' : 'Add photo';
  $('photo-remove').hidden = !profile.photo;

  // Who's signed in, shown here rather than in a second button in the top bar.
  $('account-card').hidden = !accounts;
  paintAvatar($('account-avatar'), { photo: user ? profile.photo : '', initial: user ? initial : '?' });
  $('account-title').textContent = user ? `Signed in as ${user.email}` : 'You’re not signed in';
  $('account-detail').textContent = user
    ? 'Everything you make here is saved to your account: your résumé, applications, drafts, chats and people.'
    : 'Sign in to keep your résumé, applications and drafts on every device.';
  $('account-action').textContent = user ? 'Sign out' : 'Sign in';
  $('account-password').hidden = !user || !getState().emailAccounts;
  $('danger-zone').hidden = !user;
  paintRing();
}

// ---- The completeness ring: twelve segments, one per thing that makes the tools fit you -------
const RING = [
  ['name', 'your name'], ['school', 'your school'], ['major', 'your field'], ['level', 'your year'], ['available', 'when you’re free'], ['city', 'your city'],
  ['state', 'your state'], ['radius', 'how far you’d travel'], ['work', 'how you like to work'], ['interests', 'your interests'], ['resume', 'your résumé'], ['photo', 'a photo'],
];
const SVG_NS = 'http://www.w3.org/2000/svg';
function ringValues() {
  const form = $('profile-form');
  const value = (k) => (k === 'resume' ? $('resume')?.value : k === 'photo' ? getState().profile.photo : form?.elements[k]?.value) || '';
  return RING.map(([k, label]) => ({ k, label, on: String(value(k)).trim().length > 0 }));
}
function paintRing() {
  const host = $('profile-ring');
  if (!host) return;
  const items = ringValues();
  const done = items.filter((x) => x.on).length;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  const r = 52;
  const gap = 4; // degrees between segments
  items.forEach((x, i) => {
    const a0 = ((i * 30 + gap / 2 - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * 30 - gap / 2 - 90) * Math.PI) / 180;
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', `M ${60 + r * Math.cos(a0)} ${60 + r * Math.sin(a0)} A ${r} ${r} 0 0 1 ${60 + r * Math.cos(a1)} ${60 + r * Math.sin(a1)}`);
    p.setAttribute('class', `pf-seg${x.on ? ' on' : ''}`);
    svg.append(p);
  });
  const centre = el('div', null, 'pf-ring-value');
  centre.append(el('strong', String(done)), el('span', 'of 12'));
  const missing = items.filter((x) => !x.on).map((x) => x.label);
  const ask = missing.length > 2 ? `Add ${missing[0]}, ${missing[1]} and ${missing.length - 2} more.` : missing.length === 2 ? `Add ${missing[0]} and ${missing[1]}.` : `Add ${missing[0]}.`;
  const note = el('p', done === 12 ? 'Complete. Every tool can fit its answers to you.' : `${ask} Searches, Local Scout and drafts use them.`, 'pf-ring-note');
  const dial = el('div', null, 'pf-ring-dial');
  dial.append(svg, centre);
  host.replaceChildren(dial, note);
  host.setAttribute('role', 'img');
  host.setAttribute('aria-label', `Profile ${done} of 12 complete`);
}

/** Signed out: a Sign in button next to the profile button. Signed in: just the profile button. */
export function renderAccountButton() {
  const { user, accounts } = getState();
  $('account-button').hidden = !accounts || !!user;
}

/**
 * The sign-in dialog. Google first when it's switched on, then email and password:
 * sign in, create an account (confirmed with a code from the email), or reset a forgotten password.
 * `why` says what signing in is for, e.g. Local Scout. `mode` opens it on 'signup'.
 */
export function signInDialog({ title = 'Sign in to Internium', why = '', mode = 'signin' } = {}) {
  const { google, googleOrigin, accounts, emailAccounts } = getState();
  // Tapped in the page's first moments: wait for sign-in to be ready. Signed in after all? Nothing to ask.
  if (!accounts && !accountsSettled()) {
    whenAccountsSettle().then(() => !getState().user && accountsSettled() && signInDialog({ title, why, mode }));
    return;
  }
  if (!accounts) {
    openDialog('Accounts are coming soon', ['Sign-in isn’t switched on yet. Your work is saved on this device in the meantime.']);
    return;
  }
  // Which feature sent them here, by its fixed heading ("Sign in to search by voice").
  noteTool(`${mode === 'signup' ? 'Opened sign-up' : 'Opened sign-in'}${title === 'Sign in to Internium' ? '' : `: ${title}`}`);
  const body = openDialog(title, [why || 'Keep your profile, saved items and applications on every device.']);
  if (title !== 'Sign in to Internium') $('dialog-title').dataset.own = title;
  // Google refuses sign-in inside Instagram's and TikTok's own browsers, so there it's email.
  const app = emailAccounts ? inAppBrowser() : '';
  if (app) body.append(el('p', `Use your email here. Google doesn’t allow its sign-in inside ${app}. To use Google, open internium.app in Safari or Chrome.`, 'in-app-note'));
  if (google && !app) {
    const slot = el('div', null, 'google-slot');
    const g = el('button', null, 'button google-button');
    g.type = 'button';
    g.append(googleMark(), el('span', 'Continue with Google'));
    g.addEventListener('click', async () => {
      g.disabled = true;
      g.lastChild.textContent = 'Opening Google…';
      try {
        await signInWithGoogle();
        if (window.FieldworkApp) {
          // The app: Google opened in the phone's browser; the dialog closes once they're back.
          g.lastChild.textContent = 'Finish signing in with Google…';
          const done = () => {
            if (getState().user && $('dialog').open && body.contains(g)) closeDialog();
            if (getState().user) toast('Signed in.');
          };
          window.addEventListener('fieldwork:account', done, { once: true });
          setTimeout(() => {
            g.disabled = false;
            g.lastChild.textContent = 'Continue with Google';
          }, 8000);
        }
      } catch (err) {
        g.disabled = false;
        g.lastChild.textContent = 'Continue with Google';
        body.querySelector('.form-error')?.remove();
        body.append(el('p', err.message || 'Google sign-in didn’t open. Try again.', 'form-error'));
      }
    });
    slot.append(g);
    body.append(slot);
    if (canUseGoogleButton(googleOrigin)) googleOwnButton(slot, g, body);
    if (emailAccounts) body.append(el('p', 'or use your email', 'or-rule'));
  }
  if (emailAccounts) {
    const panel = el('div', null, 'auth-panel');
    body.append(panel);
    emailPanel(panel, mode, { google: google && !app });
  }
  (body.querySelector('.google-button:not(:disabled)') || (google && !app ? $('dialog-close') : body.querySelector('input')))?.focus();
}

/**
 * Swap our button for Google's own, which names internium.app instead of Supabase's address.
 * Ours waits, switched off, while Google's loads, and comes back if Google's can't be used.
 */
async function googleOwnButton(slot, ours, body) {
  const label = ours.lastChild;
  const useOurs = () => {
    ours.disabled = false;
    label.textContent = 'Continue with Google';
    slot.replaceChildren(ours);
  };
  ours.disabled = true;
  try {
    await renderGoogleButton(slot, async (token, nonce) => {
      body.querySelector('.form-error')?.remove();
      label.textContent = 'Signing you in…';
      slot.replaceChildren(ours);
      try {
        await signInWithGoogleToken(token, nonce);
        if (slot.isConnected) closeDialog();
        toast('Signed in.');
      } catch (err) {
        console.warn('Google sign-in', err);
        useOurs();
        slot.after(el('p', 'Google sign-in didn’t finish. Press the button to try again.', 'form-error'));
      }
    });
  } catch {
    useOurs();
  }
}

// ---- Email and password ----------------------------------------------------------------

// Set while a reset is finished by code here, so Supabase's recovery event doesn't ask twice.
let resetByCode = false;

const TITLES = { signin: 'Sign in to Internium', signup: 'Create your Internium account', code: 'Confirm your email', forgot: 'Reset your password', reset: 'Choose a new password' };

function input(type, label, attrs = {}) {
  const wrap = el('label', null, 'auth-field');
  wrap.append(el('span', label));
  const box = el('span', null, type === 'password' ? 'password-box' : '');
  const i = el('input');
  Object.assign(i, { type, required: true, ...attrs });
  box.append(i);
  if (type === 'password') {
    const eye = el('button', 'Show', 'link-button show-password');
    eye.type = 'button';
    eye.setAttribute('aria-label', 'Show password');
    eye.addEventListener('click', () => {
      const show = i.type === 'password';
      i.type = show ? 'text' : 'password';
      eye.textContent = show ? 'Hide' : 'Show';
      eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    box.append(eye);
  }
  wrap.append(box);
  return { wrap, i };
}

function codeInput() {
  // Supabase's code length is a project setting (6 to 10 digits), so take any of those,
  // with or without spaces.
  return input('text', 'Code from the email', {
    inputMode: 'numeric',
    autocomplete: 'one-time-code',
    pattern: '[0-9 ]{6,14}',
    maxLength: 14,
    placeholder: 'Numbers only',
    className: 'code-input',
  });
}

/** The digits of a typed or pasted code. */
export const codeDigits = (v) => String(v || '').replace(/\D/g, '');

const linkButton = (text, onClick) => {
  const b = el('button', text, 'link-button');
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

/** A "Send a new code" button that waits a minute between sends. */
function resendButton(send) {
  const b = linkButton('Send a new code', async () => {
    b.disabled = true;
    try {
      await send();
      toast('A new code is on its way.');
      let left = 60;
      b.textContent = `Send a new code (${left}s)`;
      const t = setInterval(() => {
        left -= 1;
        b.textContent = left > 0 ? `Send a new code (${left}s)` : 'Send a new code';
        if (left <= 0) {
          clearInterval(t);
          b.disabled = false;
        }
      }, 1000);
    } catch (err) {
      b.disabled = false;
      toast(authError(err));
    }
  });
  return b;
}

/** One email step: a form that shows its own errors and keeps the button busy while it works. */
function step(panel, { mode, lead, fields, submit, run, links = [] }) {
  const h = $('dialog-title');
  // "Start your free trial" stays the heading while they sign in or sign up; the later steps name themselves.
  if (h && TITLES[mode]) h.textContent = (['signin', 'signup'].includes(mode) && h.dataset.own) || TITLES[mode];
  // The 'why' line under the title only fits signing in and signing up.
  const why = h?.nextElementSibling;
  if (why?.tagName === 'P' && TITLES[mode]) why.hidden = !['signin', 'signup'].includes(mode);
  const form = el('form', null, 'stack auth-form');
  form.noValidate = false;
  const button = el('button', submit, 'button');
  form.append(...(lead ? [el('p', lead, 'auth-lead')] : []), ...fields.map((f) => f.wrap), button);
  if (links.length) {
    const row = el('div', null, 'auth-links');
    row.append(...links);
    form.append(row);
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelector('.form-error')?.remove();
    button.disabled = true;
    const label = button.textContent;
    button.textContent = 'One moment…';
    try {
      await run();
    } catch (err) {
      if (!form.isConnected) return;
      form.insertBefore(el('p', authError(err), 'form-error'), button.nextSibling);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
  panel.replaceChildren(form);
  fields[0]?.i.focus();
  return form;
}

function signedIn() {
  closeDialog();
  toast('Signed in.');
}

function emailPanel(panel, mode, ctx, remembered = '') {
  const go = (m, email = remembered) => emailPanel(panel, m, ctx, email);
  const emailField = () => {
    const f = input('email', 'Email address', { autocomplete: 'email', placeholder: 'you@gmail.com', value: remembered });
    return f;
  };
  const strong = (pw) => {
    if (pw.length < 8) throw new Error('Use at least 8 characters for your password.');
  };

  if (mode === 'signin') {
    const email = emailField();
    const pw = input('password', 'Password', { autocomplete: 'current-password' });
    step(panel, {
      mode,
      fields: [email, pw],
      submit: 'Sign in',
      links: [linkButton('Forgot password?', () => go('forgot', email.i.value.trim())), linkButton('New here? Create an account', () => go('signup', email.i.value.trim()))],
      run: async () => {
        const address = email.i.value.trim();
        try {
          await signInWithEmail(address, pw.i.value);
        } catch (err) {
          if (/not confirmed/i.test(err.message || '')) {
            await resendSignupCode(address).catch(() => {});
            return go('code', address);
          }
          throw err;
        }
        signedIn();
      },
    });
    return;
  }

  if (mode === 'signup') {
    const email = emailField();
    const pw = input('password', 'Password', { autocomplete: 'new-password', minLength: 8 });
    pw.wrap.append(el('small', 'At least 8 characters.', 'fine'));
    step(panel, {
      mode,
      fields: [email, pw],
      submit: 'Create account',
      links: [linkButton('Already have an account? Sign in', () => go('signin', email.i.value.trim()))],
      run: async () => {
        strong(pw.i.value);
        const address = email.i.value.trim();
        const r = await signUpWithEmail(address, pw.i.value);
        if (r.signedIn) return signedIn();
        go('code', address);
      },
    });
    return;
  }

  if (mode === 'code') {
    const code = codeInput();
    step(panel, {
      mode,
      lead: `We emailed a code to ${remembered}. Type the numbers from that email. It can take a minute to arrive; check spam if you don’t see it.`,
      fields: [code],
      submit: 'Confirm email',
      links: [resendButton(() => resendSignupCode(remembered)), linkButton('Use a different email', () => go('signup'))],
      run: async () => {
        await verifyEmailCode(remembered, codeDigits(code.i.value), 'signup');
        closeDialog();
        toast('Email confirmed. You’re signed in.');
      },
    });
    return;
  }

  if (mode === 'forgot') {
    const email = emailField();
    step(panel, {
      mode,
      lead: 'We’ll email you a code to set a new password.',
      fields: [email],
      submit: 'Email me a code',
      links: [linkButton('Back to sign in', () => go('signin', email.i.value.trim()))],
      run: async () => {
        const address = email.i.value.trim();
        await sendPasswordReset(address);
        go('reset', address);
      },
    });
    return;
  }

  if (mode === 'reset') {
    const code = codeInput();
    const pw = input('password', 'New password', { autocomplete: 'new-password', minLength: 8 });
    pw.wrap.append(el('small', 'At least 8 characters.', 'fine'));
    step(panel, {
      mode,
      lead: `If there’s an account for ${remembered}, a code is on its way. Enter it with your new password.`,
      fields: [code, pw],
      submit: 'Set new password',
      links: [resendButton(() => sendPasswordReset(remembered)), linkButton('Back to sign in', () => go('signin'))],
      run: async () => {
        strong(pw.i.value);
        resetByCode = true;
        setTimeout(() => (resetByCode = false), 5000);
        await verifyEmailCode(remembered, codeDigits(code.i.value), 'recovery');
        await setPassword(pw.i.value);
        closeDialog();
        toast('Password changed. You’re signed in.');
      },
    });
  }
}

/** Change (or, for a Google account, add) the password of the signed-in account. */
export function passwordDialog({ recovery = false } = {}) {
  const { user } = getState();
  if (!user) return;
  const body = openDialog(recovery ? 'Choose a new password' : 'Change your password', [
    recovery ? `Set a new password for ${user.email}.` : `For ${user.email}. You can still use Continue with Google if you signed up that way.`,
  ]);
  const panel = el('div', null, 'auth-panel');
  body.append(panel);
  const ask = (needCode) => {
    const pw = input('password', 'New password', { autocomplete: 'new-password', minLength: 8 });
    pw.wrap.append(el('small', 'At least 8 characters.', 'fine'));
    const fields = [pw];
    const code = needCode ? codeInput() : null;
    if (code) fields.unshift(code);
    step(panel, {
      mode: '',
      lead: needCode ? `We emailed a code to ${user.email} to confirm it’s you.` : '',
      fields,
      submit: 'Save password',
      run: async () => {
        if (pw.i.value.length < 8) throw new Error('Use at least 8 characters for your password.');
        try {
          await setPassword(pw.i.value, (code ? codeDigits(code.i.value) : undefined));
        } catch (err) {
          if (err.code === 'reauth') return ask(true);
          throw err;
        }
        closeDialog();
        toast('Password saved.');
      },
    });
  };
  ask(false);
}

/** Supabase's account errors, in plain words. */
export function authError(err, google = getState().google) {
  const message = String(err?.message || '');
  if (/invalid login credentials/i.test(message)) return 'That email and password don’t match. Check them, or reset your password.';
  if (/already (been )?registered|already exists|user_exists/i.test(message) || err?.code === 'user_exists')
    return 'There’s already an account with this email. Sign in, or reset your password.';
  if (/password.*(at least|characters|weak|pwned|leaked|known)/i.test(message))
    return 'Choose a stronger password: at least 8 characters, and not one you use elsewhere.';
  if (/same.*password|different from the old/i.test(message)) return 'Choose a password that’s different from your old one.';
  if (/token|otp|code/i.test(message) && /expired|invalid|not found/i.test(message)) return 'That code is wrong or has expired. Check it, or send a new one.';
  if (/signups? not allowed|signup.*disabled/i.test(message)) return 'New accounts are closed right now. Try again soon.';
  if (/unable to validate email|invalid.*email|email.*invalid/i.test(message)) return 'Check the email address.';
  return signInError(message, google);
}

/** Supabase's email errors, in plain words. */
export function signInError(message, google) {
  if (/not authori[sz]ed/i.test(message))
    return google
      ? 'Email sign-in isn’t open to every address yet. Use Continue with Google above.'
      : 'Email sign-in isn’t open to every address yet. Try again in a few days.';
  if (/rate limit|too many|security purposes/i.test(message))
    return google
      ? 'Too many emails were sent. Use Continue with Google, or wait a few minutes and try again.'
      : 'Too many emails were sent. Wait a few minutes and try again.';
  return message || 'That didn’t work. Try again.';
}

function googleMark() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  for (const [fill, d] of [
    ['#EA4335', 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'],
    ['#4285F4', 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'],
    ['#FBBC05', 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'],
    ['#34A853', 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'],
  ]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('fill', fill);
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function deleteAccountDialog() {
  const { user } = getState();
  const body = openDialog('Delete your account?', [
    `This deletes ${user.email} and everything in it: profile, photo, saved items, applications and roadmap.`,
    'If you have Pro, it stops right away and you won’t be charged again. This can’t be undone.',
  ]);
  const form = el('form', null, 'confirm-delete');
  const label = el('label', 'Type DELETE to confirm');
  const input = el('input');
  input.autocomplete = 'off';
  input.spellcheck = false;
  label.append(input);
  const go = el('button', 'Delete my account', 'button danger');
  go.disabled = true;
  input.addEventListener('input', () => (go.disabled = input.value.trim().toUpperCase() !== 'DELETE'));
  form.append(label, go);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    go.disabled = true;
    go.textContent = 'Deleting…';
    form.querySelector('.form-error')?.remove();
    try {
      await deleteAccount();
      startOver('Your account was deleted.');
    } catch (err) {
      go.disabled = false;
      go.textContent = 'Delete my account';
      form.append(el('p', err.message, 'form-error'));
    }
  });
  body.append(form);
  input.focus();
}

/** Reload on Home, so nothing of theirs is left on the page or in its memory (a chat, Gmail access). */
function startOver(notice) {
  try {
    sessionStorage.setItem('fieldwork-notice', notice);
  } catch {
    /* they just won't see the message */
  }
  history.replaceState(null, '', '/#home');
  location.reload();
}

/** Sign out once everything is saved. If something couldn't be saved, say what would be lost and let them stay. */
async function signOutDialog() {
  const leave = async (button) => {
    button.disabled = true;
    await signOut();
    startOver('Signed out. Sign in again on any device to pick up where you left off.');
  };
  const button = $('account-action');
  button.disabled = true;
  button.textContent = 'Saving…';
  const unsaved = await saveEverything();
  const here = onlyInThisBrowser(unsaved);
  if (unsaved.includes('file') && (await getResumeFile())) here.unshift('your résumé file');
  if (!here.length) return leave(button);
  button.disabled = false;
  button.textContent = 'Sign out';
  const body = openDialog('Sign out?', ['Some of your work couldn’t be saved to your account. Check your connection and try again in a minute.', 'If you sign out now, you’ll lose the latest changes to:']);
  const list = el('ul', null, 'sign-out-list');
  for (const x of here) list.append(el('li', x[0].toUpperCase() + x.slice(1)));
  const go = el('button', 'Sign out', 'button');
  const stay = el('button', 'Stay signed in', 'button ghost');
  go.type = stay.type = 'button';
  go.addEventListener('click', () => leave(go));
  stay.addEventListener('click', () => closeDialog());
  const actions = el('div', null, 'row-actions');
  actions.append(go, stay);
  body.append(list, actions);
  stay.focus();
}

export function initProfile() {
  $('profile-resume-file').append(resumeFileCard());
  // The ring follows the form as they type, before anything is saved.
  $('profile-form').addEventListener('input', paintRing);
  $('profile-form').addEventListener('change', paintRing);
  fillStateSelect($('profile-form').querySelector('[data-states]'), 'Choose a state');
  const formValues = () => ({ ...Object.fromEntries(new FormData($('profile-form'))), photo: getState().profile.photo });
  $('profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    // Save the résumé first: saving the profile re-renders the form.
    setResume($('resume').value);
    saveProfile(formValues());
    $('profile-status').textContent = 'Profile saved.';
    toast('Profile saved.');
  });
  $('clear-data').addEventListener('click', async () => {
    const { user } = getState();
    const msg = user
      ? 'Delete your profile, résumé, saved opportunities, applications, drafts and chats from your account? This cannot be undone. Export first if you want a copy.'
      : 'Delete your profile, résumé, saved opportunities, applications and drafts from this browser? Export first if you want a copy.';
    if (!confirm(msg)) return;
    try {
      await deleteWorkspace();
      $('profile-status').textContent = 'Your workspace was deleted.';
      toast('Workspace deleted.');
    } catch {
      toast('Could not delete everything. Check your connection and try again.');
    }
  });
  $('account-button').addEventListener('click', () => signInDialog());
  $('account-action').addEventListener('click', async () => {
    if (!getState().user) return signInDialog();
    await signOutDialog();
  });
  $('delete-account').addEventListener('click', () => deleteAccountDialog());
  $('account-password').addEventListener('click', () => passwordDialog());
  // Opened the reset link from the email: set the new password now.
  window.addEventListener('fieldwork:password-recovery', () => {
    if (resetByCode) return;
    if (getState().user) return passwordDialog({ recovery: true });
    window.addEventListener('fieldwork:account', () => passwordDialog({ recovery: true }), { once: true });
  });

  // The photo saves as soon as it's chosen, along with whatever is in the form.
  $('photo-pick').addEventListener('click', () => $('photo-input').click());
  $('photo-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const field = $('photo-preview').closest('.photo-field');
    field.classList.add('busy');
    try {
      setResume($('resume').value);
      saveProfile({ ...formValues(), photo: await squarePhoto(file) });
      $('profile-status').textContent = 'Photo saved.';
    } catch (err) {
      toast(err.message || 'That photo couldn’t be used. Try another.');
    } finally {
      field.classList.remove('busy');
    }
  });
  $('photo-remove').addEventListener('click', () => {
    setResume($('resume').value);
    saveProfile({ ...formValues(), photo: '' });
    $('profile-status').textContent = 'Photo removed.';
  });
}
