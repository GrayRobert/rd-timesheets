// Google sign-in with the token client. The access token (valid about an hour) is kept in sessionStorage so a page
// refresh in the same tab stays signed in. It is never written to localStorage and is cleared on sign-out or when the tab closes.
const SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';
const CID_KEY = 'rdts.googleClientId';
const DEFAULT_CLIENT_ID = '704900007464-68g1q0c1nucagif0cob35vv74k3t6dev.apps.googleusercontent.com'; // public, not a secret
const SESS_KEY = 'rdts.session'; const LAST_EMAIL = 'rdts.lastEmail';
let tokenClient = null; let token = null; let expiresAt = 0; let email = '';
(function restore() {
  try { const s = JSON.parse(sessionStorage.getItem(SESS_KEY) || 'null'); if (s && s.token && s.expiresAt > Date.now()) { token = s.token; expiresAt = s.expiresAt; email = s.email || ''; } else sessionStorage.removeItem(SESS_KEY); } catch { /* ignore */ }
})();
const persist = () => { try { sessionStorage.setItem(SESS_KEY, JSON.stringify({ token, expiresAt, email })); if (email) localStorage.setItem(LAST_EMAIL, email); } catch { /* ignore */ } };
export const lastEmail = () => { try { return localStorage.getItem(LAST_EMAIL) || ''; } catch { return ''; } };
// An explicit Sign out stops silent re-sign-in attempts until the next interactive sign-in succeeds.
const NOSILENT_KEY = 'rdts.noSilentSignIn';
export const silentSuppressed = () => { try { return !!localStorage.getItem(NOSILENT_KEY); } catch { return false; } };
let clientInfo = '';

export const getClientId = () => localStorage.getItem(CID_KEY) || DEFAULT_CLIENT_ID;
export const setClientId = (v) => { const t = (v || '').trim(); if (!t || t === DEFAULT_CLIENT_ID) localStorage.removeItem(CID_KEY); else localStorage.setItem(CID_KEY, t); tokenClient = null; };
export const usingCustomClientId = () => !!localStorage.getItem(CID_KEY);
export const defaultClientId = () => DEFAULT_CLIENT_ID;
export const session = () => ({ signedIn: !!token && Date.now() < expiresAt, email, token: Date.now() < expiresAt ? token : null });
export const isValidClientId = (v) => /^[0-9]+-[a-z0-9_]+\.apps\.googleusercontent\.com$/i.test((v || '').trim());

function loadGsi() {
  if (globalThis.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error('Could not load Google sign-in. Check your connection or ad blocker.'));
    document.head.append(s);
  });
}

export async function signIn() {
  const cid = getClientId();
  if (!isValidClientId(cid)) throw new Error('Add a Google OAuth client ID first.');
  await loadGsi();
  const t = await new Promise((resolve, reject) => {
    tokenClient = google.accounts.oauth2.initTokenClient({ client_id: cid, scope: SCOPE, callback: (r) => (r.error ? reject(new Error(humanAuthError(r.error, r.error_description))) : resolve(r)), error_callback: (e) => reject(new Error(e.type === 'popup_closed' ? 'Sign-in was closed.' : (e.message || e.type || 'Sign-in failed.'))) });
    tokenClient.requestAccessToken({ prompt: token || lastEmail() ? '' : 'select_account', ...(lastEmail() ? { hint: lastEmail() } : {}) });
  });
  token = t.access_token; expiresAt = Date.now() + (Number(t.expires_in) - 60) * 1000;
  const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) { token = null; throw new Error('Signed in, but could not read your email address.'); }
  const u = await r.json();
  email = (u.email || '').toLowerCase();
  if (!u.email_verified && u.email_verified !== undefined) { token = null; email = ''; throw new Error('Your Google email is not verified.'); }
  persist();
  try { localStorage.removeItem(NOSILENT_KEY); } catch { /* ignore */ }
  return email;
}

export function humanAuthError(code, desc) {
  const c = String(code || '');
  if (c === 'access_denied') return 'Google refused access. Check that your Google email is added as a test user on the OAuth consent screen in Google Cloud Console (Audience / Test users), and that you tick the Sheets/Drive permission box when asked.';
  if (c === 'invalid_client' || c === 'unauthorized_client') return 'Google does not recognise this client ID. Check the Client ID, and that https://grayrobert.github.io is listed under Authorized JavaScript origins.';
  if (c === 'redirect_uri_mismatch' || c === 'origin_mismatch') return 'This site address is not an authorised JavaScript origin for the client ID. Add https://grayrobert.github.io in Google Cloud Console, then try again.';
  return `Sign-in failed (${c}${desc ? `: ${desc}` : ''}).`;
}

export function signOut() {
  if (token && globalThis.google) { try { google.accounts.oauth2.revoke(token, () => {}); } catch { /* ignore */ } }
  token = null; email = ''; expiresAt = 0;
  try { sessionStorage.removeItem(SESS_KEY); localStorage.setItem(NOSILENT_KEY, '1'); } catch { /* ignore */ }
}
void clientInfo;
