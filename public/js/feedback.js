// "Send feedback": a short form anyone can send, signed in or not. It goes to /api/feedback and
// shows up on /admin#feedback.
import { el, toast, openDialog, closeDialog } from './ui.js';
import { getState } from './store.js';
import { proHeaders } from './pro.js';
import { noteTool } from './visit.js';

const KINDS = [
  ['idea', 'An idea'],
  ['problem', 'Something’s wrong'],
  ['praise', 'Something I liked'],
  ['other', 'Something else'],
];

export function feedbackDialog() {
  const signedIn = !!getState().user;
  const body = openDialog('Send feedback', ['Tell us what to fix, add or keep. We read every message.']);
  const form = el('form', null, 'stack feedback-form');

  const kinds = el('fieldset', null, 'feedback-kinds');
  kinds.append(el('legend', 'What is it about?', 'field-title'));
  KINDS.forEach(([value, label], i) => {
    const l = el('label', null, 'feedback-kind');
    const r = Object.assign(el('input'), { type: 'radio', name: 'kind', value, checked: i === 0 });
    l.append(r, el('span', label));
    kinds.append(l);
  });

  const msgWrap = el('label', null, 'field');
  const msg = Object.assign(el('textarea'), { required: true, minLength: 3, maxLength: 2000, rows: 5, placeholder: 'What happened, or what would help?' });
  msgWrap.append(el('span', 'Your message', 'field-title'), msg);

  const fields = [kinds, msgWrap];
  let email = null;
  if (!signedIn) {
    const w = el('label', null, 'field');
    email = Object.assign(el('input'), { type: 'email', maxLength: 200, autocomplete: 'email', placeholder: 'you@gmail.com' });
    w.append(el('span', 'Your email (optional, if you’d like a reply)', 'field-title'), email);
    fields.push(w);
  }

  const button = el('button', 'Send', 'button');
  const actions = el('div', null, 'form-actions');
  const cancel = el('button', 'Cancel', 'button ghost');
  cancel.type = 'button';
  cancel.addEventListener('click', closeDialog);
  actions.append(button, cancel);
  form.append(...fields, actions, el('p', signedIn ? 'Sent with your account’s email so we can reply.' : 'Don’t include passwords or other private details.', 'fine'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelector('.form-error')?.remove();
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { ...(await proHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: form.querySelector('input[name=kind]:checked')?.value || 'other',
          message: msg.value.trim(),
          email: email?.value.trim() || '',
          page: location.hash || '#home',
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || 'That didn’t send. Try again.');
      noteTool('Sent feedback');
      closeDialog();
      toast('Thanks! Your feedback was sent.');
    } catch (err) {
      form.insertBefore(el('p', err.message, 'form-error'), actions.nextSibling);
    } finally {
      button.disabled = false;
      button.textContent = 'Send';
    }
  });
  body.append(form);
  msg.focus();
}

/** Any element with data-feedback opens the form. */
export function initFeedback() {
  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target.closest('[data-feedback]') : null;
    if (!t) return;
    e.preventDefault();
    feedbackDialog();
  });
}
