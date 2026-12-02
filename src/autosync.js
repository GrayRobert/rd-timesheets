// Quiet background sync. Never blocks the UI: it only updates a small indicator and toasts on trouble.
import { session, signIn, lastEmail, silentSuppressed } from './auth.js';
import { syncDue, silentTryDue, loadPrefs, safeToRedraw } from './setupflow.js';
import { createSheet, readMeta, readTables, writeTables, stateToTables, tablesToRecords, mergeRecords, resolveSettings, stableSettings, fingerprint, isDirty, rememberSheet, knownSheet, TABS } from './sheets.js';
import { exportJSON } from './store.js';
export { isDirty };
import { buildReport, reportTable } from './report.js';

export const repaint = () => listeners.forEach((f) => f(status));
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
    state.sync = { sheetId: r.id, url: r.url, name: 'rd-timesheets', rev: 0, at: '' };
  }
  const sy = state.sync;
  // Always read and merge before writing, so we never write over rows we have not seen. If the Sheet changes
  // while we merge, merge again (up to 3 passes) before writing.
  let meta; let merged = { added: 0, updated: 0, conflicts: 0 }; let settingsNote = '';
  const before = exportJSON(state);
  for (let pass = 0; pass < 3; pass++) {
    meta = await readMeta(s.token, sy.sheetId);
    const remote = meta.rev > 0 ? tablesToRecords(await readTables(s.token, sy.sheetId)) : { __bad: 0 };
    if (remote.__bad) throw new Error(`${remote.__bad} row(s) in the Sheet could not be read, so sync stopped rather than write over them. Open the Sheet and fix them, or restore an earlier version (File > Version history).`);
    const m = mergeRecords(state, remote);
    merged = { added: merged.added + m.added, updated: merged.updated + m.updated, conflicts: merged.conflicts + m.conflicts };
    const rs = resolveSettings(state.settings, remote.settings, sy.settingsFp);
    state.settings = rs.settings;
    if (rs.took) settingsNote = 'Settings were updated from the Sheet. ';
    if (rs.conflict) settingsNote = 'Settings were changed on this device and in the Sheet. This device\'s version was kept. ';
    if ((await readMeta(s.token, sy.sheetId)).rev === meta.rev) break;
  }
  if (merged.updated > 0) { try { localStorage.setItem('rdts.preMerge', before); } catch { /* ignore */ } }
  const rev = Math.max(meta.rev, sy.rev) + 1;
  const at = new Date().toISOString();
  await writeTables(s.token, sy.sheetId, stateToTables(state), { Report: reportTable(buildReport(state, String(new Date().getFullYear()))) }, { rev, at, by: s.email });
  sy.rev = rev; sy.at = at; sy.settingsFp = stableSettings(state.settings); sy.fp = fingerprint(state);
  rememberSheet(sy);
  ctx.save();
  const changed = merged.added + merged.updated > 0;
  return { rev, merged, changed, text: `${settingsNote}${changed ? `Merged changes from the Sheet (${merged.added} new, ${merged.updated} row(s) where the Sheet's version was newer than this device's). ` : ''}Sheet updated (revision ${rev}).` };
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

// Restore a remembered Sheet link (lost when Erase all, demo data or an import wiped the state) and sync quietly.
// Never restores a Sheet the user deliberately unlinked: knownSheet() hides it until they re-link by hand.
async function relink(ctx) {
  const k = knownSheet();
  if (!k || (ctx.state.sync && ctx.state.sync.sheetId)) return false;
  ctx.state.sync = { sheetId: k.sheetId, url: k.url || '', name: k.name || 'Tracker Sheet', rev: 0, at: '' };
  rememberSheet(ctx.state.sync);
  ctx.save();
  await syncQuiet(ctx);
  return true;
}

const ensureExpired = () => { if (status.kind !== 'error') set('expired', 'Signed out. Changes are kept on this device.'); };

async function afterSignIn(ctx, email) {
  ctx.onSignedIn(email);
  if (!(await relink(ctx)) && ctx.state.sync && ctx.state.sync.sheetId) await syncQuiet(ctx);
}

// Silent re-sign-in on load and on return to the foreground: Google hands back a fresh token with no UI when the
// browser still has the Google session and the app's consent, so most expiries never need the reconnect prompt.
// One attempt per load/foreground with a cooldown (silentTryDue), only with a known email (prompt stays ''), and
// never after an explicit Sign out. Any failure (popup blocked, interaction needed, offline) just shows the
// existing expired status and prompt.
let lastSilentTry = 0; let silentRunning = false;
export async function silentReconnect(ctx) {
  if (silentRunning) return 'running';
  const s = session(); const hasSheet = !!(ctx.state.sync && ctx.state.sync.sheetId);
  const due = silentTryDue({ signedIn: s.signedIn, hasSheet, rememberedSheet: !!knownSheet(), running: status.running, suppressed: silentSuppressed() || !lastEmail(), lastTry: lastSilentTry, now: Date.now() });
  if (!due) return 'skipped';
  lastSilentTry = Date.now(); silentRunning = true;
  try {
    const r = await Promise.race([signIn().then(() => 'ok').catch(() => 'failed'), new Promise((res) => setTimeout(() => res('failed'), 20000))]);
    if (r === 'ok') await afterSignIn(ctx, session().email);
    return r;
  } finally { silentRunning = false; }
}

// Called once from the app: ticks every 20s and syncs when due.
export function startAutoSync(ctx) {
  const tick = () => {
    const prefs = loadPrefs(); const s = session(); const hasSheet = !!(ctx.state.sync && ctx.state.sync.sheetId);
    // Signed in but the link is gone from the state and a Sheet is remembered: quietly re-link and sync.
    if (!hasSheet && s.signedIn && knownSheet() && !status.running) { relink(ctx); return; }
    // Expired or missing sign-in: try a silent re-sign-in first; if it cannot happen or fails, warn and prompt.
    const linked = hasSheet || !!knownSheet();
    if (linked && !s.signedIn && status.kind !== 'error') {
      if (status.kind !== 'expired' && !status.running) silentReconnect(ctx).then((r) => { if (r !== 'ok' && r !== 'running') ensureExpired(); });
      return;
    }
    if (syncDue({ prefs, hasSheet, signedIn: s.signedIn, running: status.running, lastAt: status.lastAt, now: Date.now() })) syncQuiet(ctx);
  };
  setInterval(tick, 20000);
  setTimeout(tick, 1500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) silentReconnect(ctx).then((r) => { if (r === 'failed') ensureExpired(); }); });
}

export async function reconnect(ctx) {
  try { await afterSignIn(ctx, await signIn()); } catch (e) { ctx.toast(e.message, true); }
}
