// Google sign-in with the token client. The access token lives in memory only and is never stored.
const SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';
const CID_KEY = 'rdts.googleClientId';
let tokenClient = null; let token = null; let expiresAt = 0; let email = '';
let clientInfo = '';

export const getClientId = () => localStorage.getItem(CID_KEY) || (globalThis.RDTS_CONFIG && globalThis.RDTS_CONFIG.googleClientId) || '';
export const setClientId = (v) => { localStorage.setItem(CID_KEY, v.trim()); tokenClient = null; };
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
    tokenClient = google.accounts.oauth2.initTokenClient({ client_id: cid, scope: SCOPE, callback: (r) => (r.error ? reject(new Error(r.error_description || r.error)) : resolve(r)), error_callback: (e) => reject(new Error(e.type === 'popup_closed' ? 'Sign-in was closed.' : (e.message || e.type || 'Sign-in failed.'))) });
    tokenClient.requestAccessToken({ prompt: token ? '' : 'select_account' });
  });
  token = t.access_token; expiresAt = Date.now() + (Number(t.expires_in) - 60) * 1000;
  const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) { token = null; throw new Error('Signed in, but could not read your email address.'); }
  const u = await r.json();
  email = (u.email || '').toLowerCase();
  if (!u.email_verified && u.email_verified !== undefined) { token = null; email = ''; throw new Error('Your Google email is not verified.'); }
  return email;
}

export function signOut() {
  if (token && globalThis.google) { try { google.accounts.oauth2.revoke(token, () => {}); } catch { /* ignore */ } }
  token = null; email = ''; expiresAt = 0;
}
void clientInfo;
