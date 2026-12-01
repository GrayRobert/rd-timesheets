import { h, field } from './dom.js';
import { getClientId, setClientId, isValidClientId, signIn, signOut, session, usingCustomClientId } from '../auth.js';
import { syncCore } from '../autosync.js';
import { setWizardOpen } from './wizard.js';

export async function syncNow(ctx, opts = {}) { return (await syncCore(ctx, opts)).text; }

export function googleCard(ctx) {
  const s = session();
  const cid = h('input', { type: 'text', value: getClientId(), placeholder: '1234567890-abc.apps.googleusercontent.com', autocapitalize: 'off', spellcheck: 'false' });
  const msg = h('p', { class: 'issues' });
  const busy = async (fn) => { msg.className = 'issues muted'; msg.textContent = 'Working...'; try { const t = await fn(); msg.className = 'issues'; msg.textContent = t || ''; ctx.rerenderKeepMsg && ctx.rerenderKeepMsg(); } catch (e) { msg.className = 'issues err-text'; msg.textContent = e.message; } };
  const sy = ctx.state.sync;
  const kids = [h('h3', {}, 'Google sign-in and Sheets'),
    h('p', { class: 'muted' }, 'Optional. Without it the app works on this device only. Signing in ties your role to your Google email and lets you send the data and the yearly report to a Google Sheet. The token is kept in memory only. The app can only touch Sheets it created (drive.file).')];
  if (!s.signedIn) {
    kids.push(field('OAuth client ID', cid, usingCustomClientId() ? 'Custom client ID, saved on this device only. Clear the box and sign in to go back to the built-in one.' : 'Built-in client ID. Self-hosting? Paste your own (Google Cloud Console, Web application). Saved on this device only.'),
      h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => {
        if (cid.value.trim() && !isValidClientId(cid.value)) { msg.className = 'issues err-text'; msg.textContent = 'That does not look like a client ID (ends .apps.googleusercontent.com).'; return; }
        setClientId(cid.value);
        busy(async () => { const email = await signIn(); ctx.onSignedIn(email); return `Signed in as ${email}.`; });
      } }, 'Sign in with Google')));
  } else {
    kids.push(h('p', {}, `Signed in as ${s.email}.`),
      h('div', { class: 'row actions' },
        h('button', { class: 'primary', onClick: () => busy(async () => { const t = await syncNow(ctx, { create: true }); ctx.rerender(); return t; }) }, sy && sy.sheetId ? 'Sync with Sheet' : 'Create Sheet and upload'),
        sy && sy.url ? h('a', { class: 'btnlink', href: sy.url, target: '_blank', rel: 'noopener' }, 'Open Sheet') : null,
        h('button', { onClick: () => { signOut(); ctx.onSignedOut(); } }, 'Sign out')));
    if (sy && sy.sheetId) kids.push(h('p', { class: 'muted' }, `Last sync: revision ${sy.rev}${sy.at ? `, ${sy.at.slice(0, 16).replace('T', ' ')} UTC` : ''}. Rows are merged newest change wins. Deleted rows are not removed from the Sheet.`));
  }
  kids.push(msg, h('div', { class: 'row actions' }, h('button', { class: 'link', onClick: () => setWizardOpen(ctx, true) }, 'Run the setup wizard')));
  return h('section', { class: 'card' }, ...kids);
}
