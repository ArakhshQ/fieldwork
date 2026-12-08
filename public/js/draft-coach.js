// "Edit with coach": a pop-up with the draft on one side and a chat on the other. The student types or
// talks, the coach edits the draft in front of them, and "Use this" puts it back where it came from.
// Nothing is sent from here.
import { el, toast } from './ui.js';
import { icon } from './icons.js';
import { getResume } from './store.js';
import { creditCost, ensurePro, proPost, profilePayload } from './pro.js';
import { openTalk, voiceAvailable } from './voice.js';

export const blanks = (text) => [...new Set(String(text || '').match(/\[[^\]\n]{2,60}\]/g) || [])];

function button(text, iconName, className) {
  const b = el('button', null, className);
  b.type = 'button';
  if (iconName) b.append(icon(iconName));
  b.append(el('span', text));
  return b;
}

/**
 * @param {object} o
 * @param {{key: 'subject'|'body'|'note'|'message', label: string, value: string, max: number, rows?: number}[]} o.parts
 * @param {string} [o.about] who it's to and why, for the coach
 * @param {string} [o.doneLabel]
 * @param {(values: Record<string, string>) => void} o.onDone
 */
export async function openDraftCoach({ parts, about = '', doneLabel = 'Use this email', onDone }) {
  if (!(await ensurePro('Edit with your coach'))) return;
  const dialog = el('dialog', null, 'dialog draft-coach');
  dialog.setAttribute('aria-labelledby', 'draft-coach-title');
  const title = el('h2', 'Edit with your coach');
  title.id = 'draft-coach-title';
  const close = el('button', '×', 'close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');

  // ---- The draft, which the student can also edit by hand
  const draft = el('section', null, 'dc-draft');
  draft.setAttribute('aria-label', 'Your draft');
  const fields = {};
  for (const p of parts) {
    const control = p.key === 'subject' ? el('input') : Object.assign(el('textarea'), { rows: p.rows || 4 });
    control.maxLength = p.max;
    control.value = p.value;
    const label = el('label', null, 'field');
    label.append(el('span', p.label, 'field-label'), control);
    fields[p.key] = control;
    draft.append(label);
  }
  const values = () => Object.fromEntries(parts.map((p) => [p.key, fields[p.key].value]));
  const original = JSON.stringify(values());
  const left = el('p', '', 'dc-blanks');
  const undo = button('Undo last change', 'refresh', 'link-button');
  const history = [];
  const paintDraft = () => {
    const open = blanks(Object.values(values()).join('\n'));
    left.textContent = open.length ? `${open.length === 1 ? '1 blank' : `${open.length} blanks`} to fill: ${open.join(', ')}` : 'No blanks left to fill.';
    left.classList.toggle('done', !open.length);
    undo.hidden = !history.length;
  };
  undo.addEventListener('click', () => {
    const before = history.pop();
    for (const [k, v] of Object.entries(before || {})) fields[k].value = v;
    paintDraft();
  });
  draft.addEventListener('input', paintDraft);
  draft.append(left, undo);

  // ---- The chat
  const chat = el('section', null, 'dc-chat');
  chat.setAttribute('aria-label', 'Chat with your coach');
  const log = el('div', null, 'dc-log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-live', 'polite');
  const chips = el('div', null, 'dc-chips');
  const form = el('form', null, 'chat-form dc-form');
  const input = Object.assign(el('textarea'), { rows: 1, maxLength: 1200, placeholder: 'Ask coach what to edit' });
  input.setAttribute('aria-label', 'Ask your coach what you want to edit');
  const send = el('button', null, 'button send');
  send.type = 'submit';
  send.setAttribute('aria-label', 'Send to coach');
  send.append(icon('send'));
  const talk = el('button', null, 'voice-button talk-button');
  talk.type = 'button';
  talk.append(icon('mic'), el('span', 'Talk', 'voice-button-text'));
  talk.setAttribute('aria-label', 'Talk with your coach');
  talk.hidden = !voiceAvailable();
  form.append(input, talk, send);
  chat.append(log, chips, form, el('p', `Each message uses ${creditCost('chat') || 2} credits.${voiceAvailable() ? ` Spoken answers use ${creditCost('speech') || 6} more.` : ''}`, 'fine'));

  const messages = [];
  let busy = false;
  const bubble = (who, text, className = '') => {
    const b = el('p', text, `dc-msg from-${who} ${className}`.trim());
    log.append(b);
    log.scrollTop = log.scrollHeight;
    return b;
  };
  const showChips = (list) => {
    chips.replaceChildren(
      ...list.map((text) => {
        const c = el('button', text, 'dc-chip');
        c.type = 'button';
        c.addEventListener('click', () => ask(text).catch(() => {}));
        return c;
      }),
    );
    log.scrollTop = log.scrollHeight; // the chips take room from the chat
  };

  /** One turn: send what they said, apply the coach's changes, and resolve with the answer. */
  async function ask(text, { voice = false } = {}) {
    const said = text.trim();
    if (!said || busy) return '';
    busy = true;
    send.disabled = true;
    const tapped = [...chips.children].map((c) => c.textContent);
    chips.replaceChildren();
    const mine = bubble('you', said);
    const thinking = bubble('coach', 'Thinking…', 'thinking');
    const before = values();
    try {
      const r = await proPost('/api/pro/draft-coach', { parts: before, messages: [...messages, { role: 'user', content: said }], about, voice, profile: profilePayload(), resume: getResume() });
      messages.push({ role: 'user', content: said }, { role: 'assistant', content: r.reply });
      const changed = Object.keys(r.changes || {}).filter((k) => fields[k]);
      if (changed.length) {
        history.push(values());
        for (const k of changed) {
          fields[k].value = r.changes[k];
          fields[k].classList.remove('dc-flash');
          void fields[k].offsetWidth; // restart the highlight
          fields[k].classList.add('dc-flash');
        }
        paintDraft();
      }
      thinking.remove();
      const b = bubble('coach', r.reply);
      if (changed.length) b.append(el('span', 'Draft updated', 'dc-updated'));
      log.scrollTop = log.scrollHeight;
      showChips(r.suggestions || []);
      return r.reply;
    } catch (e) {
      thinking.remove();
      mine.remove();
      if (!voice) input.value = said; // nothing is lost: they can press send again
      bubble('coach', e.message, 'error');
      showChips(tapped);
      throw e;
    } finally {
      busy = false;
      send.disabled = false;
    }
  }

  const submit = () => {
    const text = input.value;
    if (!text.trim() || busy) return;
    input.value = '';
    ask(text).catch(() => {});
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  });
  talk.addEventListener('click', () =>
    openTalk({
      greeting: 'I have your draft here. What would you like to change?',
      foot: 'Your draft changes as you talk. Nothing is sent from here.',
      reply: (said) => ask(said, { voice: true }),
      show: () => {
        const box = el('div', null, 'dc-talk-draft');
        for (const p of parts) box.append(el('h3', p.label), el('p', fields[p.key].value));
        return box;
      },
    }),
  );

  // ---- Finishing
  const foot = el('div', null, 'dc-foot');
  const done = button(doneLabel, 'check', 'button foil');
  const cancel = button('Cancel', null, 'button ghost');
  foot.append(done, cancel);
  const shut = () => {
    dialog.close();
    dialog.remove();
  };
  const leave = () => {
    if (JSON.stringify(values()) !== original && !confirm('Close without keeping these changes?')) return;
    shut();
  };
  done.addEventListener('click', () => {
    const v = values();
    shut();
    onDone(v);
    toast(blanks(Object.values(v).join('\n')).length ? 'Updated. There are still [brackets] to fill before you send.' : 'Updated. Read it once, then send it.');
  });
  cancel.addEventListener('click', leave);
  close.addEventListener('click', leave);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    leave();
  });

  const body = el('div', null, 'dc-body');
  body.append(draft, chat);
  dialog.append(close, title, body, foot);
  document.body.append(dialog);
  dialog.showModal();
  paintDraft();
  const open = blanks(Object.values(values()).join('\n'));
  bubble('coach', open.length ? `What would you like to change? I also see ${open.length === 1 ? 'a blank' : `${open.length} blanks`} to fill: ${open.join(', ')}. Tell me what goes there, or ask me for ideas.` : 'What would you like to change? Ask for an edit, a different tone, or ideas.');
  showChips([...(open.length ? ['Help me fill in the blanks'] : ['Suggest a stronger opening']), 'Make it shorter', 'Make it sound more natural']);
  input.focus();
}
