// Passkeys in the browser. Browsers only offer them on HTTPS with a web address
// (or on localhost) — never on a bare IP address like 192.168.1.10.
import { startRegistration, startAuthentication } from '@simplewebauthn/browser';
import api from './api';

/** Inside the Synapse desktop app, where macOS doesn't offer passkeys (see desktop/README.md). */
export const inDesktopApp = () => /\bSynapseApp\//.test(navigator.userAgent);

const VERIFIER = 'synapse.desktopVerifier';
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Desktop app: continue signing in in the normal browser. It comes back through finishBrowserSignIn. */
export async function signInWithBrowser() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  localStorage.setItem(VERIFIER, verifier);
  window.open(`/desktop-signin?challenge=${base64url(new Uint8Array(hash))}`, '_blank'); // the app opens this outside
}

export async function finishBrowserSignIn(code) {
  const verifier = localStorage.getItem(VERIFIER);
  if (!verifier) throw new Error('Start signing in from this window.');
  localStorage.removeItem(VERIFIER);
  const { data } = await api.post('/auth/desktop/token', { code, verifier });
  return data;
}

export function passkeySupport() {
  if (inDesktopApp()) return { ok: false, reason: 'Open Synapse in your browser to add a passkey. You can then sign in to this app through the browser.' };
  if (typeof window === 'undefined' || !window.PublicKeyCredential) {
    return { ok: false, reason: 'This browser doesn’t support passkeys.' };
  }
  const host = location.hostname;
  if (/^[\d.]+$/.test(host) || host.includes(':')) {
    return { ok: false, reason: 'Passkeys need Synapse to be opened at a web address (like notes.example.com) with HTTPS. They can’t be used with an IP address.' };
  }
  if (!window.isSecureContext) {
    return { ok: false, reason: 'Passkeys need a secure (https://) connection to Synapse.' };
  }
  return { ok: true };
}

// A friendly default name for a new passkey, e.g. "iPhone" or "Windows PC".
export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return 'Android phone';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/CrOS/.test(ua)) return 'Chromebook';
  return 'This device';
}

function friendlyError(err) {
  if (err?.name === 'NotAllowedError') return new Error('Cancelled, or the passkey wasn’t available.');
  if (err?.name === 'InvalidStateError') return new Error('This device already has a passkey for your account.');
  return new Error(err?.response?.data?.error || err?.message || 'Something went wrong with the passkey.');
}

/** Sign in with a passkey. Pass the mfa_token when it's the second step after a password. */
export async function signInWithPasskey(mfaToken) {
  try {
    const { data } = await api.post('/auth/passkey/options', mfaToken ? { mfa_token: mfaToken } : {});
    const response = await startAuthentication({ optionsJSON: data.options });
    const res = await api.post('/auth/passkey/verify', { challenge_id: data.challenge_id, response });
    return res.data; // { token, user }
  } catch (err) { throw friendlyError(err); }
}

/** Save a new passkey for the signed-in user. Returns recovery codes if they were just created. */
export async function registerPasskey(name) {
  try {
    const { data } = await api.post('/auth/passkeys/register/options');
    const response = await startRegistration({ optionsJSON: data.options });
    const res = await api.post('/auth/passkeys/register/verify', { challenge_id: data.challenge_id, response, name });
    return res.data;
  } catch (err) { throw friendlyError(err); }
}
