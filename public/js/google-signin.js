// Google's own "Continue with Google" button, for the website.
// Google's window names the address that asks for the sign-in. Going through Supabase's page, that is
// the Supabase address; with this button it's ours. Google hands the browser a signed ID token and
// Supabase turns it into the same session and the same account as before.
// The phone app, other addresses and browsers that block Google's script use signInWithGoogle() instead.
import { gmailAvailable, googleClientId, prepareGmail } from './gmail.js';

/** Google only allows its button on the addresses listed in our Google client, so only on the real site. */
export const ownGoogleButton = ({ googleOrigin, origin, app, ready }) => !app && ready && !!googleOrigin && googleOrigin === origin;

export const canUseGoogleButton = (googleOrigin) =>
  ownGoogleButton({ googleOrigin, origin: location.origin, app: !!window.FieldworkApp, ready: gmailAvailable() });

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** A one-time value that ties the token to this sign-in: Google gets the hash, Supabase checks the original. */
export async function makeNonce() {
  const raw = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hashed = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))));
  return { raw, hashed };
}

const within = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('Google took too long.')), ms))]);

/**
 * Put Google's button in `slot`. Rejects when Google's script can't load, so the caller can show the
 * other button. `onToken(token, nonce)` runs once the student has picked an account.
 */
export async function renderGoogleButton(slot, onToken) {
  const [google, nonce] = await Promise.all([within(prepareGmail(), 5000), makeNonce()]);
  if (!google?.accounts?.id) throw new Error('Google’s button isn’t available.');
  if (!slot.isConnected) return;
  google.accounts.id.initialize({
    client_id: googleClientId(),
    nonce: nonce.hashed,
    ux_mode: 'popup',
    auto_select: false,
    callback: (r) => r?.credential && onToken(r.credential, nonce.raw),
  });
  // Google draws the button between 200 and 400 pixels wide.
  const width = Math.round(Math.min(400, Math.max(200, slot.clientWidth)));
  slot.replaceChildren();
  google.accounts.id.renderButton(slot, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', logo_alignment: 'center', locale: 'en', width });
}
