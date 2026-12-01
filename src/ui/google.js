import { h, field } from './dom.js';
import { signIn, signOut, session } from '../auth.js';
import { syncCore } from '../autosync.js';
import { setWizardOpen } from './wizard.js';
import { selfHostSection } from './selfhost.js';
import { download } from './dom.js';

export async function syncNow(ctx, opts = {}) { return (await syncCore(ctx, opts)).text; }

export function googleCard(ctx) {
  const s = session();
  const msg = h('p', { class: 'issues' });
  const busy = async (fn) => { msg.className = 'issues muted'; msg.textContent = 'Working...'; try { const t = await fn(); msg.className = 'issues'; msg.textContent = t || ''; ctx.rerenderKeepMsg && ctx.rerenderKeepMsg(); } catch (e) { msg.className = 'issues err-text'; msg.textContent = e.message; } };
  const sy = ctx.state.sync;
  const kids = [h('h3', {}, 'Google sign-in and Sheets'),
    h('p', { class: 'muted' }, 'Optional. Without it the app works on this device only. Signing in ties your role to your Google email and lets you send the data and the yearly report to a Google Sheet. The token is kept in memory only. The app can only touch Sheets it created (drive.file).')];
  if (!s.signedIn) {
    kids.push(h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => busy(async () => { const email = await signIn(); ctx.onSignedIn(email); return `Signed in as ${email}.`; }) }, 'Sign in with Google')),
      selfHostSection(ctx));
  } else {
    kids.push(h('p', {}, `Signed in as ${s.email}.`),
      h('div', { class: 'row actions' },
        h('button', { class: 'primary', onClick: () => busy(async () => { const t = await syncNow(ctx, { create: true }); ctx.rerender(); return t; }) }, sy && sy.sheetId ? 'Sync with Sheet' : 'Create Sheet and upload'),
        sy && sy.url ? h('a', { class: 'btnlink', href: sy.url, target: '_blank', rel: 'noopener' }, 'Open Sheet') : null,
        h('button', { onClick: () => { signOut(); ctx.onSignedOut(); } }, 'Sign out')));
    if (sy && sy.sheetId) kids.push(h('p', { class: 'muted' }, `Last sync: revision ${sy.rev}${sy.at ? `, ${sy.at.slice(0, 16).replace('T', ' ')} UTC` : ''}. Rows are merged newest change wins. Deleted rows are not removed from the Sheet.`));
  }
  const bak = (() => { try { return localStorage.getItem('rdts.preMerge'); } catch { return null; } })();
  if (bak) kids.push(h('p', { class: 'muted' }, 'A sync replaced some rows with newer versions from the Sheet. A copy of this device from just before that is kept.'),
    h('div', { class: 'row actions' }, h('button', { class: 'small', onClick: () => download('rd-timesheets-before-last-merge.json', bak) }, 'Download the pre-sync backup')));
  kids.push(msg, h('div', { class: 'row actions' }, h('button', { class: 'link', onClick: () => setWizardOpen(ctx, true) }, 'Run the setup wizard')));
  return h('section', { class: 'card' }, ...kids);
}
