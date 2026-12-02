// Sync model. Each record type becomes a tab. Rows carry readable columns plus a `json` column with the
// full record and a `stamp` column (last-change time). Values are written RAW so nothing is parsed as a formula.
// Merge is last-write-wins per row on stamp (newer stamp wins, ties keep local, rows only on one side are kept).
// Deleted rows do not propagate and come back on the next sync (documented limitation).
// Every sync reads the Sheet and merges BEFORE it writes, so it never writes over rows it has not seen.
import { migrate, normRole } from './store.js';
import { entryMinutes } from './validate.js';

export const TABS = ['People', 'Projects', 'Items', 'Entries', 'Leave', 'Holidays', 'Periods', 'Audit'];
const KEYS = { People: 'id', Projects: 'id', Items: 'key', Entries: 'id', Leave: 'id', Holidays: 'date', Periods: 'id', Audit: 'id' };
const LISTS = { People: 'people', Projects: 'projects', Items: 'items', Entries: 'entries', Leave: 'leave', Holidays: 'holidays', Periods: 'periods', Audit: 'audit' };

export function stamp(rec) {
  return [rec.updatedAt, rec.createdAt, rec.approvedAt, rec.submittedAt, rec.ts, rec.qualification && rec.qualification.decidedAt, rec.proposal && rec.proposal.at,
    ...(rec.amendments || []).map((a) => a.at), ...(rec.challenges || []).map((c) => c.at)].filter(Boolean).sort().pop() || '';
}

const READABLE = {
  People: ['id', 'name', 'email', 'role', 'team', 'fte'],
  Projects: ['id', 'name', 'category', 'billable', 'archived'],
  Items: ['key', 'title', 'projectId'],
  Entries: ['id', 'person', 'date', 'start', 'end', 'projectId', 'itemKey', 'description'],
  Leave: ['id', 'person', 'date', 'type', 'hours'],
  Holidays: ['date', 'name'],
  Periods: ['id', 'person', 'month', 'status'],
  Audit: ['id', 'ts', 'actor', 'action', 'kind', 'refId'],
};

export function stateToTables(state) {
  const t = {};
  for (const tab of TABS) {
    const cols = READABLE[tab];
    const head = [...cols, ...(tab === 'Entries' ? ['minutes'] : []), 'stamp', 'json'];
    const rows = state[LISTS[tab]].map((r) => [...cols.map((c) => (r[c] === undefined || r[c] === null ? '' : typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c])), ...(tab === 'Entries' ? [entryMinutes(r)] : []), stamp(r), JSON.stringify(r)]);
    t[tab] = [head, ...rows];
  }
  t.Settings = [['json'], [JSON.stringify(state.settings)]];
  return t;
}

export function tablesToRecords(tables) {
  const out = {}; let bad = 0;
  for (const tab of TABS) {
    const rows = tables[tab] || [];
    const head = rows[0] || [];
    const ji = head.indexOf('json');
    out[LISTS[tab]] = ji < 0 ? [] : rows.slice(1).filter((r) => r && r.some((c) => c !== '' && c != null)).map((r) => { try { const v = JSON.parse(r[ji]); if (!v || typeof v !== 'object') throw new Error('x'); return v; } catch { bad++; return null; } }).filter(Boolean);
  }
  const s = tables.Settings && tables.Settings[1] && tables.Settings[1][0];
  if (s) { try { out.settings = JSON.parse(s); } catch { bad++; } }
  out.__bad = bad; // rows in the Sheet we could not read; sync must stop rather than write over them
  return out;
}

// Merge remote records into local state. Returns counts. Newer stamp wins; ties keep local.
export function mergeRecords(state, remote) {
  const res = { added: 0, updated: 0, conflicts: 0 };
  for (const tab of TABS) {
    const list = LISTS[tab]; const key = KEYS[tab];
    const local = new Map(state[list].map((r) => [r[key], r]));
    for (const r of remote[list] || []) {
      const mine = local.get(r[key]);
      if (tab === 'People') r.role = normRole(r.role);
      if (!mine) { state[list].push(r); res.added++; continue; }
      if (JSON.stringify(mine) === JSON.stringify(r)) continue;
      if (tab === 'Audit') continue;
      if (stamp(r) > stamp(mine)) { const i = state[list].indexOf(mine); state[list][i] = r; res.updated++; res.conflicts++; }
    }
  }
  state.audit.sort((a, b) => a.ts.localeCompare(b.ts));
  return res;
}

const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((q) => [q, x[q]])) : x));
export const stableSettings = (o) => stable(o || {});
// Short hash of everything that syncs. Stored after each sync; a different hash now means unsynced changes.
export function fingerprint(state) {
  const str = stable([state.people, state.projects, state.items, state.entries, state.leave, state.holidays, state.periods, state.audit, state.settings]);
  let h1 = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h1 ^= str.charCodeAt(i); h1 = Math.imul(h1, 16777619) >>> 0; }
  return `${str.length}:${h1.toString(36)}`;
}
export const isDirty = (state) => !!(state.sync && state.sync.sheetId) && state.sync.fp !== fingerprint(state);
// Settings have no per-row stamp, so use a three-way rule against what was last synced.
export function resolveSettings(local, remote, lastSynced) {
  if (!remote) return { settings: local, took: false, conflict: false };
  const l = stableSettings(local), r = stableSettings(remote);
  if (l === r) return { settings: local, took: false, conflict: false };
  if (!lastSynced || l === lastSynced) return { settings: { ...local, ...remote }, took: true, conflict: false }; // only the Sheet changed
  if (r === lastSynced) return { settings: local, took: false, conflict: false }; // only this device changed
  return { settings: local, took: false, conflict: true }; // both changed: keep this device's, tell the user
}

const LAST_KEY = 'rdts.lastSheet';
const UNLINK_KEY = 'rdts.sheetUnlinked';
// The Sheet link lives in app state. This extra record remembers the last linked Sheet on this device, so it can be
// re-linked after Erase all, Load demo data or an import wipes the state, and so the app can still warn and prompt
// when the sign-in expires while the state link is missing.
export const rememberSheet = (sy, storage = globalThis.localStorage) => { try { if (sy && sy.sheetId) { storage.setItem(LAST_KEY, JSON.stringify({ sheetId: sy.sheetId, url: sy.url || '', name: sy.name || '' })); storage.removeItem(UNLINK_KEY); } } catch { /* ignore */ } };
export const lastSheet = (storage = globalThis.localStorage) => { try { const v = JSON.parse(storage.getItem(LAST_KEY) || 'null'); return v && v.sheetId ? v : null; } catch { return null; } };
// Unlink is deliberate: the Sheet stays remembered for a manual re-link offer, but the app does not nag or auto-relink it.
export const dismissSheet = (sheetId, storage = globalThis.localStorage) => { try { if (sheetId) storage.setItem(UNLINK_KEY, sheetId); } catch { /* ignore */ } };
// The Sheet this device should be syncing with: remembered and not deliberately unlinked.
export const knownSheet = (storage = globalThis.localStorage) => {
  const l = lastSheet(storage);
  if (!l) return null;
  let d = '';
  try { d = storage.getItem(UNLINK_KEY) || ''; } catch { /* ignore */ }
  return d === l.sheetId ? null : l;
};
export const parseSheetId = (v) => { const t = (v || '').trim(); const m = t.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || t.match(/^([a-zA-Z0-9_-]{30,})$/); return m ? m[1] : ''; };

export function looksLikeTracker(tables) { return !!(tables.People && tables.People[0] && tables.People[0].includes('json') && tables.Entries); }

export function fromRemoteState(raw) { return migrate(raw); }

// ---- Google Sheets REST calls. `token` is an in-memory access token. ----
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
export function humanApiError(status, m = '') {
  const t = m.toLowerCase();
  if (status === 403 && (t.includes('has not been used') || t.includes('disabled') || t.includes('api'))) return 'The Google Sheets API is not switched on for this project. In Google Cloud Console go to APIs and services > Library, search for Google Sheets API and click Enable. Then try again.';
  if (status === 403 || status === 401) return `Google blocked the request (${status}). If you just signed in, check the Sheets API is enabled and that your email is a test user on the consent screen. Detail: ${m || 'none'}`;
  if (status === 404) return 'That Sheet was not found. It may have been deleted, or it was not created by this app.';
  if (status === 429) return 'Google is rate limiting requests. Wait a minute and try again.';
  return `Google said ${status}${m ? `: ${m}` : ''}`;
}
async function call(token, url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  if (!r.ok) {
    let m = ''; try { m = (await r.json()).error.message; } catch { /* ignore */ }
    const err = new Error(humanApiError(r.status, m)); err.status = r.status; throw err;
  }
  return r.json();
}
const q = (tab) => `'${tab}'`;

export async function createSheet(token, title, tabs) {
  const j = await call(token, API, { method: 'POST', body: JSON.stringify({ properties: { title }, sheets: tabs.map((t) => ({ properties: { title: t } })) }) });
  return { id: j.spreadsheetId, url: j.spreadsheetUrl };
}

async function ensureTabs(token, id, tabs) {
  const meta = await call(token, `${API}/${id}?fields=sheets.properties.title`);
  const have = new Set(meta.sheets.map((s) => s.properties.title));
  const add = tabs.filter((t) => !have.has(t));
  if (add.length) await call(token, `${API}/${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: add.map((t) => ({ addSheet: { properties: { title: t } } })) }) });
}

export async function readMeta(token, id) {
  try {
    const j = await call(token, `${API}/${id}/values/${encodeURIComponent(q('Meta') + '!A1:B3')}?valueRenderOption=UNFORMATTED_VALUE`);
    const v = j.values || [];
    return { rev: Number((v[0] || [])[1]) || 0, at: (v[1] || [])[1] || '', by: (v[2] || [])[1] || '' };
  } catch (e) { if (e.status === 400 || e.status === 404) return { rev: 0, at: '', by: '' }; throw e; }
}

export async function readTables(token, id) {
  const ranges = [...TABS, 'Settings'].map((t) => `ranges=${encodeURIComponent(q(t))}`).join('&');
  const j = await call(token, `${API}/${id}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE`);
  const out = {};
  [...TABS, 'Settings'].forEach((t, i) => { out[t] = (j.valueRanges[i].values || []).map((r) => r.map(String)); });
  return out;
}

export async function writeTables(token, id, tables, extraTabs = {}, meta = {}) {
  const all = { ...tables, ...extraTabs, Meta: [['revision', meta.rev || 0], ['updated', meta.at || ''], ['by', meta.by || '']] };
  const names = Object.keys(all);
  await ensureTabs(token, id, names);
  await call(token, `${API}/${id}/values:batchClear`, { method: 'POST', body: JSON.stringify({ ranges: names.map(q) }) });
  await call(token, `${API}/${id}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: names.map((n) => ({ range: `${q(n)}!A1`, values: all[n].map((r) => r.map((c) => (typeof c === 'string' && c.length > 49000 ? c.slice(0, 49000) : c))) })) }) });
}
