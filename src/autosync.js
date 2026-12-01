// Quiet background sync. Never blocks the UI: it only updates a small indicator and toasts on trouble.
import { session, signIn } from './auth.js';
import { syncDue, loadPrefs, safeToRedraw } from './setupflow.js';
import { createSheet, readMeta, readTables, writeTables, stateToTables, tablesToRecords, mergeRecords, TABS } from './sheets.js';
import { buildReport, reportTable } from './report.js';

export const status = { kind: 'off', text: '', lastAt: 0, running: false };
const listeners = new Set();
export const onStatus = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const set = (kind, text = '') => { status.kind = kind; status.text = text; listeners.forEach((f) => f(status)); };

// One sync: create the Sheet if asked, merge in newer remote rows, write everything back.
export async function syncCore(ctx, { create = false } = {}) {
  const s = session();
  if (!s.token) throw new Error('Sign in with Google first.');
  const state = ctx.state;
  if (!state.sync || !state.sync.sheetId) {
    if (!create) throw new Error('No Sheet yet.');
    const r = await createSheet(s.token, 'rd-timesheets', [...TABS, 'Settings', 'Report', 'Meta']);
    state.sync = { sheetId: r.id, url: r.url, rev: 0, at: '' };
  }
  const sy = state.sync;
  const meta = await readMeta(s.token, sy.sheetId);
  let merged = { added: 0, updated: 0, conflicts: 0 };
  if (meta.rev > sy.rev) merged = mergeRecords(state, tablesToRecords(await readTables(s.token, sy.sheetId)));
  const rev = Math.max(meta.rev, sy.rev) + 1;
  const at = new Date().toISOString();
  await writeTables(s.token, sy.sheetId, stateToTables(state), { Report: reportTable(buildReport(state, String(new Date().getFullYear()))) }, { rev, at, by: s.email });
  sy.rev = rev; sy.at = at;
  ctx.save();
  const changed = merged.added + merged.updated > 0;
  return { rev, merged, changed, text: `${changed ? `Merged changes from the Sheet (${merged.added} new, ${merged.updated} newer row(s) taken). ` : ''}Sheet updated (revision ${rev}).` };
}

export async function syncQuiet(ctx, opts = {}) {
  if (status.running) return null;
  status.running = true; set('syncing');
  try {
    const r = await syncCore(ctx, opts);
    status.lastAt = Date.now(); status.running = false; set('ok', `Synced ${new Date().toTimeString().slice(0, 5)}`);
    if (r.changed) { ctx.toast(`Sync brought in ${r.merged.added} new and ${r.merged.updated} updated row(s) from the Sheet.`); if (safeToRedraw(ctx.ui, document.activeElement && document.activeElement.tagName)) ctx.rerender(); }
    return r;
  } catch (e) {
    status.running = false; status.lastAt = Date.now();
    set(e.status === 401 ? 'expired' : 'error', e.message);
    return null;
  }
}

// Called once from the app: ticks every 20s and syncs when due.
export function startAutoSync(ctx) {
  const tick = () => {
    const prefs = loadPrefs(); const s = session(); const hasSheet = !!(ctx.state.sync && ctx.state.sync.sheetId);
    if (prefs.autoSync && hasSheet && !s.signedIn && status.kind !== 'error') { if (status.kind !== 'expired' && !status.running) set('expired', 'Sign in to keep syncing'); return; }
    if (syncDue({ prefs, hasSheet, signedIn: s.signedIn, running: status.running, lastAt: status.lastAt, now: Date.now() })) syncQuiet(ctx);
  };
  setInterval(tick, 20000);
  setTimeout(tick, 1500);
}

export async function reconnect(ctx) {
  try { const email = await signIn(); ctx.onSignedIn(email); await syncQuiet(ctx); } catch (e) { ctx.toast(e.message, true); }
}
