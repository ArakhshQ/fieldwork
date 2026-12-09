// Emails the server sends itself (not the sign-in emails: Supabase sends those through its own
// SMTP settings). Sent with Brevo's API when BREVO_API_KEY is set; otherwise nothing is sent and
// the caller carries on. MAIL_FROM (default noreply@internium.app) must be a sender verified in
// Brevo; replies go to SUPPORT_EMAIL (default support@internium.app).

const EMAIL = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function mailSettings(env = {}) {
  const from = EMAIL.test(env.MAIL_FROM || '') ? env.MAIL_FROM : 'noreply@internium.app';
  const support = EMAIL.test(env.SUPPORT_EMAIL || '') ? env.SUPPORT_EMAIL : 'support@internium.app';
  return { on: !!env.BREVO_API_KEY, from, support };
}

/** A plain, readable email in Internium's colours, with a text version. */
export function layout({ heading, paragraphs, support, button, footer }) {
  const go = button ? `\n<p style="margin:22px 0"><a href="${esc(button.url)}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#0f1730;color:#ffffff;text-decoration:none;font-weight:bold">${esc(button.label)}</a></p>` : '';
  const end = footer || `Questions? Write to ${support}.`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#0f1730">
<h2 style="margin:0 0 14px">${esc(heading)}</h2>
${paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.5">${esc(p)}</p>`).join('\n')}${go}
<p style="margin:18px 0 0;color:#646b86;font-size:13px;line-height:1.5">${esc(end)}</p>
</div>`;
  const text = `${heading}\n\n${paragraphs.join('\n\n')}${button ? `\n\n${button.label}: ${button.url}` : ''}\n\n${end}`;
  return { html, text };
}

/** Send one email. Resolves { sent: true } or { sent: false, reason }; never throws. */
export async function sendMail(env, { to, subject, heading, paragraphs, button, footer, from, replyTo }, fetchImpl = fetch) {
  const cfg = mailSettings(env);
  if (!cfg.on) return { sent: false, reason: 'off' };
  if (!EMAIL.test(to || '')) return { sent: false, reason: 'bad address' };
  const { html, text } = layout({ heading, paragraphs, support: cfg.support, button, footer });
  try {
    const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Internium', email: from || cfg.from },
        to: [{ email: to }],
        replyTo: { email: replyTo || cfg.support, name: replyTo ? 'Internium' : 'Internium Support' },
        subject,
        htmlContent: html,
        textContent: text,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { sent: false, reason: `Brevo ${res.status}` };
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: e.message || 'network' };
  }
}

export function accountDeletedEmail(email) {
  return {
    to: email,
    subject: 'Your Internium account was deleted',
    heading: 'Your account was deleted',
    paragraphs: [
      `The Internium account for ${email} was deleted just now, with its profile, résumé, saved opportunities, applications, drafts, chats and roadmap.`,
      'If you had Pro, it was stopped and you won’t be charged again. Stripe keeps its own receipts for tax records.',
      'If you didn’t do this, reply to this email right away.',
      'You’re welcome back any time.',
    ],
  };
}
