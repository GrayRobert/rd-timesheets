import { h, field } from './dom.js';
import { getClientId, setClientId, isValidClientId, signIn, signOut, session } from '../auth.js';
import { createSheet, readMeta, readTables, writeTables, stateToTables, tablesToRecords, mergeRecords, TABS } from '../sheets.js';
import { buildReport, reportTable } from '../report.js';

export async function syncNow(ctx, { create = false } = {}) {
  const s = session();
  if (!s.token) throw new Error('Sign in with Google first.');
  const state = ctx.state;
  let note = '';
  if (!state.sync || !state.sync.sheetId) {
    if (!create) throw new Error('No Sheet yet.');
    const r = await createSheet(s.token, 'rd-timesheets', [...TABS, 'Settings', 'Report', 'Meta']);
    state.sync = { sheetId: r.id, url: r.url, rev: 0, at: '' };
  }
  const sy = state.sync;
  const meta = await readMeta(s.token, sy.sheetId);
  if (meta.rev > sy.rev) {
    const m = mergeRecords(state, tablesToRecords(await readTables(s.token, sy.sheetId)));
    note = `Merged changes from the Sheet (${m.added} new, ${m.updated} newer row(s) taken). `;
  }
  const rev = Math.max(meta.rev, sy.rev) + 1;
  const at = new Date().toISOString();
  const year = String(new Date().getFullYear());
  await writeTables(s.token, sy.sheetId, stateToTables(state), { Report: reportTable(buildReport(state, year)) }, { rev, at, by: s.email });
  sy.rev = rev; sy.at = at;
  ctx.save();
  return `${note}Sheet updated (revision ${rev}).`;
}

export function googleCard(ctx) {
  const s = session();
  const cid = h('input', { type: 'text', value: getClientId(), placeholder: '1234567890-abc.apps.googleusercontent.com', autocapitalize: 'off', spellcheck: 'false' });
  const msg = h('p', { class: 'issues' });
  const busy = async (fn) => { msg.className = 'issues muted'; msg.textContent = 'Working...'; try { const t = await fn(); msg.className = 'issues'; msg.textContent = t || ''; ctx.rerenderKeepMsg && ctx.rerenderKeepMsg(); } catch (e) { msg.className = 'issues err-text'; msg.textContent = e.message; } };
  const sy = ctx.state.sync;
  const kids = [h('h3', {}, 'Google sign-in and Sheets'),
    h('p', { class: 'muted' }, 'Optional. Without it the app works on this device only. Signing in ties your role to your Google email and lets you send the data and the yearly report to a Google Sheet. The token is kept in memory only. The app can only touch Sheets it created (drive.file).')];
  if (!s.signedIn) {
    kids.push(field('OAuth client ID', cid, 'From Google Cloud Console, type Web application. Not a secret.'),
      h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => {
        if (!isValidClientId(cid.value)) { msg.className = 'issues err-text'; msg.textContent = 'That does not look like a client ID (ends .apps.googleusercontent.com).'; return; }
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
  kids.push(msg);
  return h('section', { class: 'card' }, ...kids);
}
