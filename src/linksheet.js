// Link a Sheet to this device (an existing one the user created or was given), or unlink it. The link is app state:
// signing out or an expired token never touches it. Only Unlink, Erase all, Load demo data or an import clears it.
import { session } from './auth.js';
import { readTables, tablesToRecords, looksLikeTracker, rememberSheet, dismissSheet } from './sheets.js';
import { syncCore } from './autosync.js';

export async function linkSheet(ctx, { id, url = '', name = '' }) {
  const tok = session().token; if (!tok) throw new Error('Sign in with Google first.');
  let t;
  try { t = await readTables(tok, id); } catch (e) { throw new Error(`${e.message} If this Sheet was made with a different Google client, use "Pick from Drive" instead.`); }
  if (!looksLikeTracker(t)) throw new Error('That Sheet is not an rd-timesheets tracker.');
  if (tablesToRecords(t).__bad) throw new Error('Some rows in that Sheet could not be read. Open it and fix them, or restore an earlier version, then try again.');
  const nE = ctx.state.entries.length, nP = ctx.state.people.length;
  if ((nE || nP) && !confirm(`This device has ${nP} people and ${nE} time entries. Linking merges them with the Sheet: the newer version of each record wins, nothing is deleted. Continue?`)) throw new Error('Cancelled. Nothing was changed.');
  ctx.state.sync = { sheetId: id, url: url || `https://docs.google.com/spreadsheets/d/${id}/edit`, name: name || 'Tracker Sheet', rev: 0, at: '' };
  rememberSheet(ctx.state.sync);
  const r = await syncCore(ctx);
  ctx.save();
  return `Linked. ${r.text}${teamNote(ctx)}`;
}

export function unlinkSheet(ctx) { const id = ctx.state.sync && ctx.state.sync.sheetId; rememberSheet(ctx.state.sync); dismissSheet(id); ctx.state.sync = null; ctx.save(); }

// After a manual sync, say plainly if the signed-in email is not on the team list (the Timer would show a claim screen).
export function teamNote(ctx) { return ctx.signedInAs && !ctx.actor() ? ` Note: ${ctx.signedInAs} is not on the team list yet. Open the Timer tab to claim a person, or ask a reviewer to add your email.` : ''; }
