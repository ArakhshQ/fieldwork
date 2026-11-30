// Profile form and account sign-in.
import { $, el, toast, openDialog, closeDialog, fillStateSelect } from './ui.js';
import { resumeFileCard, clearResumeFile } from './resume-file.js';
import { getState, saveProfile, deleteWorkspace, sendSignInLink, signInWithGoogle, signOut, getResume, setResume } from './store.js';

export function renderProfile() {
  const { profile, user, accounts } = getState();
  const form = $('profile-form');
  for (const field of form.elements) {
    if (!field.name || document.activeElement === field) continue;
    field.value = profile[field.name] || '';
  }
  if (document.activeElement !== $('resume')) $('resume').value = getResume();
  $('profile-where').textContent = user
    ? `Synced to ${user.email}.`
    : accounts
      ? 'Saved on this device. Sign in to keep it in sync everywhere.'
      : 'Saved on this device.';
  $('clear-data').textContent = user ? 'Delete my saved data' : 'Delete my workspace';
}

export function renderAccountButton() {
  const { user, accounts } = getState();
  const b = $('account-button');
  b.hidden = !accounts;
  b.classList.toggle('signed-in', !!user);
  if (user) {
    b.textContent = 'Account';
    b.setAttribute('aria-label', `Account: ${user.email}`);
    b.title = user.email;
  } else {
    b.textContent = 'Sign in';
    b.removeAttribute('aria-label');
    b.title = '';
  }
}

/**
 * The sign-in dialog. Google first when it's switched on (no email needed),
 * then an emailed link. `why` says what signing in is for, e.g. Local Scout.
 */
export function signInDialog({ title = 'Sign in to Fieldwork', why = '' } = {}) {
  const { google, accounts } = getState();
  if (!accounts) {
    openDialog('Accounts are coming soon', ['Sign-in isn’t switched on yet. Your work is saved on this device in the meantime.']);
    return;
  }
  const body = openDialog(title, [
    why || 'Keep your profile, saved items and applications on every device.',
  ]);
  if (google) {
    const g = el('button', null, 'button google-button');
    g.type = 'button';
    g.append(googleMark(), el('span', 'Continue with Google'));
    g.addEventListener('click', async () => {
      g.disabled = true;
      g.lastChild.textContent = 'Opening Google…';
      try {
        await signInWithGoogle();
      } catch (err) {
        g.disabled = false;
        g.lastChild.textContent = 'Continue with Google';
        body.querySelector('.form-error')?.remove();
        body.append(el('p', err.message || 'Google sign-in didn’t open. Try again.', 'form-error'));
      }
    });
    body.append(g, el('p', 'or get a sign-in link by email', 'or-rule'));
  }
  const form = el('form', null, 'stack');
  const label = el('label', 'Email address');
  const email = el('input');
  email.type = 'email';
  email.required = true;
  email.autocomplete = 'email';
  email.placeholder = 'you@school.edu';
  label.append(email);
  const send = el('button', 'Email me a sign-in link', google ? 'button ghost' : 'button');
  form.append(label, send);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    send.disabled = true;
    send.textContent = 'Sending…';
    try {
      await sendSignInLink(email.value.trim());
      body.replaceChildren(
        Object.assign(el('h2', 'Check your email'), { id: 'dialog-title' }),
        el('p', `We sent a sign-in link to ${email.value.trim()}. It can take a minute to arrive; check spam if you don’t see it.`),
        el('p', 'Anything you saved on this device will move into your account when you sign in.', 'fine'),
      );
    } catch (err) {
      send.disabled = false;
      send.textContent = 'Email me a sign-in link';
      form.querySelector('.form-error')?.remove();
      form.append(el('p', signInError(err.message || '', google), 'form-error'));
    }
  });
  body.append(form);
  (body.querySelector('.google-button') || email).focus();
}

/** Supabase's email errors, in plain words. */
export function signInError(message, google) {
  if (/not authori[sz]ed/i.test(message))
    return google
      ? 'Email sign-in isn’t open to every address yet. Use Continue with Google above.'
      : 'Email sign-in isn’t open to every address yet. Try again in a few days.';
  if (/rate limit|too many/i.test(message))
    return google
      ? 'Too many sign-in emails were sent. Use Continue with Google, or wait a few minutes and try again.'
      : 'Too many sign-in emails were sent. Wait a few minutes and try again.';
  return message || 'The email could not be sent. Try again.';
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

function accountDialog() {
  const { user } = getState();
  const body = openDialog('Your account', [`Signed in as ${user.email}.`, 'Your profile, saved items and applications sync to every device where you sign in.']);
  const out = el('button', 'Sign out', 'button ghost');
  out.addEventListener('click', async () => {
    out.disabled = true;
    await signOut();
    closeDialog();
    toast('Signed out. Your data is safe in your account.');
  });
  body.append(out);
}

export function initProfile() {
  $('profile-resume-file').append(resumeFileCard());
  fillStateSelect($('profile-form').querySelector('[data-states]'), 'Choose a state');
  $('profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    // Save the résumé first: saving the profile re-renders the form.
    setResume($('resume').value);
    saveProfile(Object.fromEntries(new FormData(e.target)));
    $('profile-status').textContent = 'Profile saved.';
    toast('Profile saved.');
  });
  $('clear-data').addEventListener('click', async () => {
    const { user } = getState();
    const msg = user
      ? 'Delete your profile, saved opportunities and applications from your account? This cannot be undone. Export first if you want a copy.'
      : 'Delete your profile, saved opportunities and applications from this browser? Export first if you want a copy.';
    if (!confirm(msg)) return;
    try {
      await deleteWorkspace();
      await clearResumeFile();
      try {
        localStorage.removeItem('fieldwork-assist');
      } catch {
        /* storage blocked */
      }
      $('profile-status').textContent = 'Your workspace was deleted.';
      toast('Workspace deleted.');
    } catch {
      toast('Could not delete everything. Check your connection and try again.');
    }
  });
  $('account-button').addEventListener('click', () => (getState().user ? accountDialog() : signInDialog()));
}
