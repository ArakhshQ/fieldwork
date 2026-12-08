// One email editor for every draft in Internium: edit, then send from Gmail (when it's
// switched on) or open it in Gmail or Outlook. Nothing is ever sent without a click.
import { el, toast } from './ui.js';
import { icon } from './icons.js';
import { openDraftCoach } from './draft-coach.js';
import { getResumeFile } from './resume-file.js';
import { gmailAvailable, gmailConnected, prepareGmail, sendGmail, sendsLeftToday, validEmail, MAX_ATTACHMENT } from './gmail.js';

const query = (params) =>
  Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
export function composeLinks(to, subject, body) {
  return {
    gmail: `https://mail.google.com/mail/?${query({ view: 'cm', fs: '1', to, su: subject, body })}`,
    outlook: `https://outlook.office.com/mail/deeplink/compose?${query({ to, subject, body })}`,
  };
}

// The attached file is kept for this visit only, so one pick works for several emails.
let attached = null;

function field(label, control) {
  const l = el('label', label);
  l.append(control);
  return l;
}

/**
 * @param {object} o
 * @param {string} [o.to] @param {string} o.subject @param {string} o.body
 * @param {string} [o.toPlaceholder] @param {string} [o.hint] @param {string} [o.about] who it's to and why, for the coach
 * @param {(sent: {to: string, subject: string, body: string, via: 'gmail' | 'self'}) => void} o.onSent
 * @param {(m: {to: string, subject: string, body: string}) => void} [o.onChange] called as they edit
 * @param {() => void} [o.regenerate]
 * @param {string} [o.sentLabel] label for the "I sent it myself" button
 */
export function mailEditor({ to = '', subject, body, toPlaceholder = 'Their email', hint, onSent, onChange, regenerate, sentLabel = 'I sent it myself', about = '' }) {
  const box = el('div', null, 'mail-editor');
  const toInput = Object.assign(el('input'), { type: 'email', placeholder: toPlaceholder, value: to, maxLength: 200 });
  const subj = Object.assign(el('input'), { maxLength: 150, value: subject });
  const text = el('textarea', null, 'email-body');
  text.rows = 12;
  text.value = body;
  box.append(field('To', toInput), field('Subject', subj), field('Email', text));
  box.append(el('p', hint || 'Read it once and make it yours. Replace anything in [brackets].', 'fine'));
  const read = () => ({ to: toInput.value.trim(), subject: subj.value.trim(), body: text.value });
  if (onChange) for (const f of [toInput, subj, text]) f.addEventListener('input', () => onChange(read()));
  const coach = el('button', null, 'button ghost coach-edit');
  coach.type = 'button';
  coach.append(icon('chat'), el('span', 'Edit with coach'));
  coach.addEventListener('click', () =>
    openDraftCoach({
      parts: [
        { key: 'subject', label: 'Subject', value: subj.value, max: 150 },
        { key: 'body', label: 'Email', value: text.value, max: 4000, rows: 13 },
      ],
      about: about || `An email${toInput.value ? ` to ${toInput.value}` : ''} about an internship or research position.`,
      onDone: (v) => {
        subj.value = v.subject;
        text.value = v.body;
        onChange?.(read());
      },
    }),
  );
  box.append(coach);

  if (gmailAvailable()) {
    prepareGmail()?.catch(() => {});
    const send = el('div', null, 'gmail-send');
    const file = Object.assign(el('input'), { type: 'file', accept: '.pdf,.doc,.docx' });
    file.className = 'visually-hidden';
    const pick = el('label', null, 'attach');
    const pickText = el('span', attached ? `Attached: ${attached.name}` : 'Attach your résumé (PDF)');
    pick.append(file, pickText);
    // Attach the résumé saved in Profile, unless something else was picked this visit.
    if (!attached)
      getResumeFile().then((f) => {
        if (f && !attached) {
          attached = { name: f.name, type: f.type, bytes: f.bytes };
          pickText.textContent = `Attached: ${f.name}`;
        }
      });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      if (f.size > MAX_ATTACHMENT) return toast('That file is over 5 MB. Export a smaller PDF.');
      attached = { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) };
      pickText.textContent = `Attached: ${f.name}`;
    });
    const go = el('button', null, 'button foil');
    go.type = 'button';
    go.append(el('span', gmailConnected() ? 'Send from my Gmail' : 'Connect Gmail and send'));
    const note = el('p', `Sends from your own Gmail. Internium can send email for you but can’t read your inbox. ${sendsLeftToday()} sends left today.`, 'fine');
    go.addEventListener('click', async () => {
      const m = read();
      if (!validEmail(m.to)) {
        toInput.focus();
        return toast('Add their email address in “To”.');
      }
      if (/\[[^\]]{2,40}\]/.test(m.body)) {
        text.focus();
        return toast('Fill in the [brackets] before sending, or press Edit with coach.');
      }
      if (!attached && /attach/i.test(m.body) && !confirm('The email says something is attached, but nothing is. Send it anyway?')) return;
      go.disabled = true;
      go.classList.add('is-busy');
      try {
        const sent = await sendGmail({ ...m, attachment: attached || undefined });
        toast(`Sent to ${m.to}.`);
        // The thread lets Internium spot a reply later (only if the student turns that on).
        onSent({ ...m, via: 'gmail', threadId: sent?.threadId || '' });
      } catch (e) {
        toast(e.message);
      } finally {
        go.disabled = false;
        go.classList.remove('is-busy');
      }
    });
    send.append(go, pick);
    box.append(send, note);
  }

  const row = el('div', null, 'row-actions');
  const open = (which) => {
    const m = read();
    window.open(composeLinks(m.to, m.subject, m.body)[which], '_blank', 'noopener');
  };
  const gm = el('button', 'Open in Gmail', gmailAvailable() ? 'button ghost' : 'button');
  gm.type = 'button';
  gm.addEventListener('click', () => open('gmail'));
  const ol = el('button', 'Open in Outlook', 'button ghost');
  ol.type = 'button';
  ol.addEventListener('click', () => open('outlook'));
  const copy = el('button', 'Copy', 'button ghost');
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    const m = read();
    await navigator.clipboard.writeText(`Subject: ${m.subject}\n\n${m.body}`).catch(() => {});
    toast('Copied.');
  });
  row.append(gm, ol, copy);
  if (regenerate) {
    const redo = el('button', 'Write a different version', 'link-button');
    redo.type = 'button';
    redo.addEventListener('click', regenerate);
    row.append(redo);
  }
  const mine = el('button', sentLabel, 'link-button');
  mine.type = 'button';
  mine.addEventListener('click', () => onSent({ ...read(), via: 'self' }));
  const sentRow = el('div', null, 'row-actions sent-row');
  sentRow.append(mine);
  box.append(row, sentRow);
  return box;
}
