// Profile form and account sign-in.
import { $, el, toast, openDialog, closeDialog, fillStateSelect } from './ui.js';
import { resumeFileCard, clearResumeFile } from './resume-file.js';
import { getState, saveProfile, deleteWorkspace, deleteAccount, sendSignInLink, signInWithGoogle, signOut, getResume, setResume } from './store.js';
import { squarePhoto, paintAvatar } from './photo.js';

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
    ? 'Your profile, saved items and applications sync to every device where you sign in.'
    : 'Sign in to keep your profile, saved items and applications on every device.';
  $('account-action').textContent = user ? 'Sign out' : 'Sign in';
  $('danger-zone').hidden = !user;
}

/** Signed out: a Sign in button next to the profile button. Signed in: just the profile button. */
export function renderAccountButton() {
  const { user, accounts } = getState();
  $('account-button').hidden = !accounts || !!user;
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
      await clearResumeFile();
      try {
        localStorage.removeItem('fieldwork-assist');
      } catch {
        /* storage blocked */
      }
      closeDialog();
      location.hash = '#home';
      toast('Your account was deleted.');
    } catch (err) {
      go.disabled = false;
      go.textContent = 'Delete my account';
      form.append(el('p', err.message, 'form-error'));
    }
  });
  body.append(form);
  input.focus();
}

export function initProfile() {
  $('profile-resume-file').append(resumeFileCard());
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
  $('account-button').addEventListener('click', () => signInDialog());
  $('account-action').addEventListener('click', async () => {
    if (!getState().user) return signInDialog();
    $('account-action').disabled = true;
    await signOut();
    $('account-action').disabled = false;
    toast('Signed out. Your data is safe in your account.');
  });
  $('delete-account').addEventListener('click', () => deleteAccountDialog());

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
