// Send email from the student's own Gmail, only when they press Send.
// Google gives the browser a short-lived token for one scope, gmail.send, which can send
// mail but cannot read the inbox. The token stays in this tab's memory: it is never sent
// to Internium's server or saved, and it expires within an hour.
//
// Tracking replies is a separate, optional permission (gmail.metadata): it lets Internium see
// who wrote in the threads of emails it sent, and the dates, but never what any email says.
// It is asked for only when the student presses "Check Gmail for replies".
let clientId = '';
let token = '';
let expiresAt = 0;
let gis = null;

const SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const READ_SCOPE = 'https://www.googleapis.com/auth/gmail.metadata';
let readToken = '';
let readExpiresAt = 0;
const DAILY_CAP = 25;
const SENT_KEY = 'fieldwork-gmail-sent';
export const MAX_ATTACHMENT = 5 * 1024 * 1024;

let replies = false;
export function initGmail(c) {
  clientId = c && typeof c.clientId === 'string' ? c.clientId : '';
  replies = !!clientId && c.replies === true;
}
export const gmailAvailable = () => !!clientId;
export const googleClientId = () => clientId; // also used by the sign-in button (google-signin.js)
// Reply checks need gmail.metadata, a "restricted" scope: Google only allows it for every user after a
// paid security assessment. Off unless GMAIL_REPLY_CHECK=on (fine for the up-to-100 test users).
export const gmailRepliesAvailable = () => replies;
export const gmailConnected = () => !!token && Date.now() < expiresAt;

/** Load Google's sign-in script ahead of time, so pressing Send can open the popup at once. */
export function prepareGmail() {
  if (!clientId || gis) return gis;
  gis = new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve(window.google);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve(window.google);
    s.onerror = () => {
      gis = null;
      reject(new Error('Couldn’t reach Google. Check your connection and try again.'));
    };
    document.head.append(s);
  });
  return gis;
}

function requestToken(scope = SCOPE) {
  const reading = scope === READ_SCOPE;
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope,
      callback: (r) => {
        if (r.error || !r.access_token)
          return reject(new Error(reading ? 'Gmail wasn’t connected, so replies weren’t checked.' : 'Gmail wasn’t connected. You can still open the email in Gmail and send it there.'));
        if (!window.google.accounts.oauth2.hasGrantedAllScopes(r, scope))
          return reject(new Error(reading ? 'Internium needs permission to see replies. Tick the box on Google’s screen and try again.' : 'Internium needs permission to send email for you. Tick the box on Google’s screen and try again.'));
        const until = Date.now() + (Number(r.expires_in) || 3600) * 1000 - 60000;
        if (reading) (readToken = r.access_token), (readExpiresAt = until);
        else (token = r.access_token), (expiresAt = until);
        resolve(r.access_token);
      },
      error_callback: (e) =>
        reject(new Error(e?.type === 'popup_closed' ? 'The Google window was closed before Gmail was connected.' : 'Google blocked the popup. Allow popups for this site and press Send again.')),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

/** Ask Google for permission to send. Call from a click. */
export async function connectGmail() {
  if (!clientId) throw new Error('Sending from Gmail isn’t switched on yet.');
  if (gmailConnected()) return token;
  if (!window.google?.accounts?.oauth2) await prepareGmail();
  return requestToken();
}

/**
 * Look for replies in the threads of emails Internium sent. Takes [{id, threadId, sentAt}] and
 * resolves [{id, repliedAt}] for the ones someone answered. Call from a click (Google may ask).
 */
export async function checkReplies(items) {
  if (!clientId) throw new Error('Gmail isn’t switched on yet.');
  const list = items.filter((x) => x?.threadId && /^[\w-]{6,40}$/.test(x.threadId)).slice(0, 40);
  if (!list.length) return [];
  if (!(readToken && Date.now() < readExpiresAt)) {
    if (!window.google?.accounts?.oauth2) await prepareGmail();
    await requestToken(READ_SCOPE);
  }
  const out = [];
  for (const x of list) {
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${x.threadId}?format=metadata&metadataHeaders=From`, {
      headers: { Authorization: `Bearer ${readToken}` },
    }).catch(() => null);
    if (res?.status === 401) {
      readToken = '';
      throw new Error('Gmail needs you to connect again. Press the button once more.');
    }
    if (!res?.ok) continue;
    const thread = await res.json().catch(() => ({}));
    const sent = new Date(x.sentAt || 0).valueOf();
    // A reply is any message in the thread that the student didn't send, after they sent theirs.
    const reply = (thread.messages || []).find((msg) => !(msg.labelIds || []).includes('SENT') && Number(msg.internalDate) > sent);
    if (reply) out.push({ id: x.id, repliedAt: new Date(Number(reply.internalDate)).toISOString() });
  }
  return out;
}

export function disconnectGmail() {
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token, () => {});
  token = '';
  expiresAt = 0;
  if (readToken && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(readToken, () => {});
  readToken = '';
  readExpiresAt = 0;
}

// ---- Daily limit (kept in this browser) -------------------------------------------------

const today = () => new Date().toISOString().slice(0, 10);
function sentToday() {
  try {
    const v = JSON.parse(localStorage.getItem(SENT_KEY));
    return v && v.day === today() ? v.n : 0;
  } catch {
    return 0;
  }
}
function countSend() {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify({ day: today(), n: sentToday() + 1 }));
  } catch {
    /* storage blocked */
  }
}
export const sendsLeftToday = () => Math.max(0, DAILY_CAP - sentToday());

// ---- Building the message ------------------------------------------------------------

const EMAIL = /^[^\s@<>()",;:]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export const validEmail = (s) => EMAIL.test(String(s || '').trim());

function b64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const utf8 = (s) => new TextEncoder().encode(s);
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');
/** RFC 2047 encoded header value, so names and subjects keep accents and quotes. */
const header = (s) => `=?UTF-8?B?${b64(utf8(s))}?=`;
const safeName = (n) => String(n || 'attachment').replace(/[\r\n"\\]/g, '').slice(0, 120) || 'attachment';

/**
 * Build a raw MIME message (base64url) with an optional attachment.
 * @param {{to: string, subject: string, body: string, attachment?: {name: string, type: string, bytes: Uint8Array}}} m
 */
export function buildMessage({ to, subject, body, attachment }) {
  const addr = String(to || '').trim();
  if (!validEmail(addr)) throw new Error('Add one valid email address in “To”.');
  const subj = String(subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  if (!subj) throw new Error('Add a subject.');
  const text = String(body || '').replace(/\r?\n/g, '\r\n');
  if (!text.trim()) throw new Error('The email is empty.');
  const head = [`To: ${addr}`, `Subject: ${header(subj)}`, 'MIME-Version: 1.0'];
  const textPart = ['Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(b64(utf8(text)))].join('\r\n');
  let mime;
  if (attachment) {
    const boundary = `fw_${crypto.randomUUID().replace(/-/g, '')}`;
    const name = safeName(attachment.name);
    mime = [
      ...head,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      textPart,
      `--${boundary}`,
      `Content-Type: ${/^[\w.+-]+\/[\w.+-]+$/.test(attachment.type || '') ? attachment.type : 'application/octet-stream'}; name="${name}"`,
      `Content-Disposition: attachment; filename="${name}"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap76(b64(attachment.bytes)),
      `--${boundary}--`,
      '',
    ].join('\r\n');
  } else {
    mime = [...head, textPart].join('\r\n');
  }
  return b64(utf8(mime)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Send one email. Asks Google for permission first if needed. */
export async function sendGmail(message) {
  if (sendsLeftToday() <= 0) throw new Error(`You’ve sent ${DAILY_CAP} emails from Internium today. That’s the daily limit, to keep your Gmail account safe. Send more tomorrow, or open the email in Gmail.`);
  const raw = buildMessage(message);
  for (let attempt = 0; attempt < 2; attempt++) {
    await connectGmail();
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
    }).catch(() => null);
    if (res?.ok) {
      countSend();
      return res.json().catch(() => ({}));
    }
    if (res && res.status === 401 && attempt === 0) {
      token = '';
      expiresAt = 0;
      continue;
    }
    if (res?.status === 429) throw new Error('Gmail says you’re sending too fast. Wait a few minutes and try again.');
    if (res?.status === 403) throw new Error('Gmail refused to send this. Check that the account can send email, or open it in Gmail instead.');
    throw new Error('The email didn’t send. Check your connection and try again.');
  }
  throw new Error('Gmail needs you to connect again. Press Send once more.');
}
