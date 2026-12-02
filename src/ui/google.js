import { h, field } from './dom.js';
import { signIn, signOut, session } from '../auth.js';
import { pickSheet } from '../picker.js';
import { linkSheet, unlinkSheet, teamNote } from '../linksheet.js';
import { lastSheet, parseSheetId, knownSheet } from '../sheets.js';
import { syncCore } from '../autosync.js';
import { setWizardOpen } from './wizard.js';
import { selfHostSection } from './selfhost.js';
import { download } from './dom.js';

export async function syncNow(ctx, opts = {}) {
  const t = (await syncCore(ctx, opts)).text;
  return t + teamNote(ctx);
}

export function googleCard(ctx) {
  const s = session();
  const msg = h('p', { class: 'issues' });
  const busy = async (fn) => { msg.className = 'issues muted'; msg.textContent = 'Working...'; try { const t = await fn(); msg.className = 'issues'; msg.textContent = t || ''; ctx.rerenderKeepMsg && ctx.rerenderKeepMsg(); } catch (e) { msg.className = 'issues err-text'; msg.textContent = e.message; } };
  const sy = ctx.state.sync;
  const kids = [h('h3', {}, 'Google sign-in and Sheets'),
    h('p', { class: 'muted' }, 'Optional. Without it the app works on this device only. Signing in ties your role to your Google email and lets you send the data and the yearly report to a Google Sheet. The sign-in token stays in this browser tab only and lasts about an hour. The app can only touch Sheets it created (drive.file).')];
  if (!s.signedIn) {
    if (sy && sy.sheetId) kids.push(h('p', { class: 'muted' }, 'Linked Sheet: ', h('a', { href: sy.url, target: '_blank', rel: 'noopener' }, sy.name || 'Open the Sheet'), '. Signing out or an expired sign-in never unlinks it. Changes stay on this device until you sign in.'));
    else { const k = knownSheet(); if (k) kids.push(h('p', { class: 'muted' }, 'This device synced with ', k.url ? h('a', { href: k.url, target: '_blank', rel: 'noopener' }, k.name || 'your Sheet') : (k.name || 'a Sheet'), ' before. Sign in and it re-links and syncs by itself.')); }
    kids.push(h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => busy(async () => { const email = await signIn(); ctx.onSignedIn(email); return `Signed in as ${email}.`; }) }, 'Sign in with Google')),
      selfHostSection(ctx));
  } else {
    kids.push(h('p', {}, `Signed in as ${s.email}.`));
    if (sy && sy.sheetId) {
      kids.push(h('p', {}, 'Linked Sheet: ', h('a', { href: sy.url, target: '_blank', rel: 'noopener' }, sy.name || 'Open the Sheet')),
        h('div', { class: 'row actions' },
          h('button', { class: 'primary', onClick: () => busy(async () => { const t = await syncNow(ctx, { create: true }); ctx.rerender(); return t; }) }, 'Sync now'),
          h('button', { onClick: () => { if (confirm('Unlink this Sheet from this device? Your data stays here and in the Sheet. You can link it again later.')) { unlinkSheet(ctx); ctx.rerender(); } } }, 'Unlink'),
          h('button', { onClick: () => { signOut(); ctx.onSignedOut(); } }, 'Sign out')));
      kids.push(h('p', { class: 'muted' }, `Last sync: revision ${sy.rev}${sy.at ? `, ${sy.at.slice(0, 16).replace('T', ' ')} UTC` : ''}. Rows are merged per record, newest change wins. Deleted rows are not removed from the Sheet.`));
    } else {
      const last = lastSheet();
      const link = h('input', { type: 'text', placeholder: 'https://docs.google.com/spreadsheets/d/...', autocapitalize: 'off', spellcheck: 'false' });
      kids.push(h('p', { class: 'muted' }, 'No Sheet is linked on this device. Link the one you already have, or create a new one.'));
      if (last) kids.push(h('p', {}, 'Previously linked: ', h('a', { href: last.url, target: '_blank', rel: 'noopener' }, last.name || 'your Sheet')),
        h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => busy(async () => { const t = await linkSheet(ctx, { id: last.sheetId, url: last.url, name: last.name }); ctx.rerender(); return t; }) }, 'Re-link it')));
      kids.push(field('Link an existing Sheet', link, 'Paste the Sheet link from your browser or from the person who shared it.'),
        h('div', { class: 'row actions' },
          h('button', { class: last ? '' : 'primary', onClick: () => busy(async () => { const id = parseSheetId(link.value); if (!id) throw new Error('That does not look like a Google Sheet link.'); const t = await linkSheet(ctx, { id }); ctx.rerender(); return t; }) }, 'Link this Sheet'),
          h('button', { onClick: () => busy(async () => { const f = await pickSheet(s.token); const t = await linkSheet(ctx, { id: f.id, url: f.url, name: f.name }); ctx.rerender(); return t; }) }, 'Pick from Drive')),
        h('div', { class: 'row actions' },
          h('button', { onClick: () => { if (last && !confirm('You had a Sheet linked before. Create a brand new one anyway? Most people want to re-link instead.')) return; busy(async () => { const t = await syncNow(ctx, { create: true }); ctx.rerender(); return t; }); } }, 'Create a new Sheet and upload'),
          h('button', { onClick: () => { signOut(); ctx.onSignedOut(); } }, 'Sign out')));
    }
  }
  const bak = (() => { try { return localStorage.getItem('rdts.preMerge'); } catch { return null; } })();
  if (bak) kids.push(h('p', { class: 'muted' }, 'A sync replaced some rows with newer versions from the Sheet. A copy of this device from just before that is kept.'),
    h('div', { class: 'row actions' }, h('button', { class: 'small', onClick: () => download('rd-timesheets-before-last-merge.json', bak) }, 'Download the pre-sync backup')));
  kids.push(msg, h('div', { class: 'row actions' }, h('button', { class: 'link', onClick: () => setWizardOpen(ctx, true) }, 'Run the setup wizard')));
  return h('section', { class: 'card' }, ...kids);
}
