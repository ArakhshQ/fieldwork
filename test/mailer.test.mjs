import test from 'node:test';
import assert from 'node:assert/strict';
import { sendMail, mailSettings, layout, accountDeletedEmail } from '../lib/mailer.mjs';

test('mail settings default to the Internium addresses and ignore bad values', () => {
  assert.deepEqual(mailSettings({}), { on: false, from: 'noreply@internium.app', support: 'support@internium.app' });
  assert.equal(mailSettings({ MAIL_FROM: 'not an email', BREVO_API_KEY: 'k' }).from, 'noreply@internium.app');
  assert.equal(mailSettings({ MAIL_FROM: 'hello@internium.app' }).from, 'hello@internium.app');
});

test('the email body escapes HTML', () => {
  const { html, text } = layout({ heading: 'Hi <b>', paragraphs: ['a & <script>'], support: 's@x.io' });
  assert.ok(!html.includes('<script>'));
  assert.match(html, /a &amp; &lt;script&gt;/);
  assert.match(text, /a & <script>/);
});

test('sendMail never throws: off, bad address, Brevo error, network error', async () => {
  const msg = accountDeletedEmail('sam@uni.edu');
  assert.deepEqual(await sendMail({}, msg), { sent: false, reason: 'off' });
  const env = { BREVO_API_KEY: 'k' };
  assert.deepEqual(await sendMail(env, { ...msg, to: 'nope' }, async () => assert.fail('no call')), { sent: false, reason: 'bad address' });
  assert.deepEqual(await sendMail(env, msg, async () => ({ ok: false, status: 401 })), { sent: false, reason: 'Brevo 401' });
  assert.equal((await sendMail(env, msg, async () => { throw new Error('down'); })).sent, false);
  assert.deepEqual(await sendMail(env, msg, async () => ({ ok: true, status: 201 })), { sent: true });
});
