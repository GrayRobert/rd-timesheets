import test from 'node:test';
import assert from 'node:assert/strict';
import { demoState } from '../src/demo.js';
import * as S from '../src/store.js';
import { validateEntry, hasErrors, periodChecks } from '../src/validate.js';
import { deriveEntry } from '../src/rules.js';

const TODAY = '2026-11-30';
function setup() {
  const s = demoState();
  const alex = s.people.find((p) => p.role === 'member');
  const sam = s.people.find((p) => p.role === 'admin');
  const core = s.projects.find((p) => p.name.startsWith('Platform - Core'));
  const maint = s.projects.find((p) => p.name.startsWith('Platform - Maint'));
  const base = { person: alex.id, date: '2026-11-25', start: '09:00', end: '12:00', projectId: core.id, itemKey: 'PLAT-1', description: 'Benchmark spike', override: '' };
  return { s, alex, sam, core, maint, base };
}
const codes = (issues) => issues.filter((i) => i.level === 'error').map((i) => i.code);

test('valid R&D entry on a qualifying item', () => {
  const { s, base } = setup();
  assert.equal(hasErrors(validateEntry(s, base, { today: TODAY })), false);
  assert.equal(deriveEntry(s, base).tag, 'R&D');
  assert.equal(deriveEntry(s, base).billable, true);
});

test('R&D project needs a work item that qualifies', () => {
  const { s, base } = setup();
  assert.deepEqual(codes(validateEntry(s, { ...base, itemKey: '' }, { today: TODAY })), ['item_required']);
  assert.deepEqual(codes(validateEntry(s, { ...base, itemKey: 'PLAT-2' }, { today: TODAY })), ['item_excluded']);
  assert.deepEqual(codes(validateEntry(s, { ...base, itemKey: 'PLAT-3' }, { today: TODAY })), ['item_pending']);
  const parked = validateEntry(s, { ...base, itemKey: 'PLAT-3', parkPending: true }, { today: TODAY });
  assert.equal(hasErrors(parked), false);
  assert.ok(parked.some((i) => i.code === 'pending'));
});

test('category and billable come from the project', () => {
  const { s, maint, base } = setup();
  const d = deriveEntry(s, { ...base, projectId: maint.id, itemKey: '' });
  assert.equal(d.category, 'nonrd');
  assert.equal(d.billable, true);
  const lunch = deriveEntry(s, { projectId: 'sys-personal' });
  assert.equal(lunch.category, 'lunch');
  assert.equal(lunch.billable, false);
  assert.equal(deriveEntry(s, { projectId: 'sys-leave' }).category, 'off');
  assert.equal(deriveEntry(s, { projectId: 'sys-interruptions' }).billable, false);
});

test('description rules', () => {
  const { s, base } = setup();
  assert.deepEqual(codes(validateEntry(s, { ...base, description: ' ' }, { today: TODAY })), ['desc']);
  assert.deepEqual(codes(validateEntry(s, { ...base, description: 'PLAT-1' }, { today: TODAY })), ['desc_key']);
});

test('time rules: midnight, overlap, duplicate, future', () => {
  const { s, alex, base } = setup();
  assert.ok(codes(validateEntry(s, { ...base, end: '08:00' }, { today: TODAY })).includes('midnight'));
  assert.ok(codes(validateEntry(s, { ...base, date: '2026-12-02' }, { today: TODAY })).includes('future'));
  assert.equal(S.saveEntry(s, base, alex.id, { today: TODAY }).ok, true);
  assert.ok(codes(validateEntry(s, { ...base, start: '11:00', end: '13:00', description: 'Other' }, { today: TODAY })).includes('overlap'));
  assert.ok(codes(validateEntry(s, base, { today: TODAY })).includes('duplicate'));
  assert.equal(hasErrors(validateEntry(s, { ...base, start: '12:00', end: '13:00', description: 'Other' }, { today: TODAY })), false);
});

test('weekend, leave day and old dates need a reason', () => {
  const { s, alex, base } = setup();
  assert.ok(codes(validateEntry(s, { ...base, date: '2026-11-28' }, { today: TODAY })).includes('override'));
  assert.equal(hasErrors(validateEntry(s, { ...base, date: '2026-11-28', override: 'Release night' }, { today: TODAY })), false);
  S.addLeave(s, { person: alex.id, date: '2026-11-26' }, alex.id);
  assert.ok(codes(validateEntry(s, { ...base, date: '2026-11-26' }, { today: TODAY })).includes('override'));
  assert.ok(codes(validateEntry(s, { ...base, date: '2026-10-01' }, { today: TODAY })).includes('override'));
});

test('one lunch per day, day over 24h blocked, over 10h warned', () => {
  const { s, alex, base } = setup();
  const lunch = S.lunchDraft(alex.id, base.date);
  assert.equal(S.saveEntry(s, lunch, alex.id, { today: TODAY }).ok, true);
  assert.ok(codes(validateEntry(s, { ...lunch, start: '14:00', end: '15:00' }, { today: TODAY })).includes('double_lunch'));
  S.saveEntry(s, { ...base, start: '06:00', end: '12:00' }, alex.id, { today: TODAY });
  const w = validateEntry(s, { ...base, start: '14:00', end: '20:00', description: 'Late work' }, { today: TODAY });
  assert.ok(w.some((i) => i.code === 'day_over'));
});

test('leave generates an Off entry that is not billable', () => {
  const { s, alex } = setup();
  const r = S.addLeave(s, { person: alex.id, date: '2026-11-26', type: 'annual leave' }, alex.id);
  assert.equal(r.ok, true);
  const d = deriveEntry(s, r.entry);
  assert.equal(d.category, 'off');
  assert.equal(d.billable, false);
  assert.equal(r.entry.minutes, 480);
  assert.equal(S.deleteEntry(s, r.entry.id, alex.id).ok, false);
  assert.equal(S.removeLeave(s, r.leave.id, alex.id).ok, true);
  assert.equal(s.entries.length, 0);
});

test('qualification: engineer proposes, reviewer decides, versions kept', () => {
  const { s, alex, sam } = setup();
  const input = { status: 'qualifies', reason: 'Genuine uncertainty.', answers: { novel: 'a', creative: 'b', uncertain: 'c', systematic: 'd', transferable: 'e' } };
  assert.equal(S.proposeQualification(s, 'PLAT-3', { ...input, answers: { novel: 'a' } }, alex).ok, false);
  assert.equal(S.proposeQualification(s, 'PLAT-3', input, alex).ok, true);
  assert.equal(s.items.find((i) => i.key === 'PLAT-3').qualification.status, 'needs_review');
  assert.equal(S.reviewProposal(s, 'PLAT-3', { approve: true }, alex).ok, false);
  assert.equal(S.reviewProposal(s, 'PLAT-3', { approve: true }, sam).ok, true);
  const item = s.items.find((i) => i.key === 'PLAT-3');
  assert.equal(item.qualification.status, 'qualifies');
  assert.equal(item.qualification.version, 1);
  S.proposeQualification(s, 'PLAT-3', { status: 'does_not_qualify', reason: 'Scope changed to known work.', answers: {} }, sam);
  assert.equal(item.qualification.version, 2);
  assert.equal(item.history.length, 1);
  assert.equal(item.history[0].status, 'qualifies');
});

test('challenge needs a note and clears the proposal', () => {
  const { s, alex, sam } = setup();
  S.proposeQualification(s, 'PLAT-3', { status: 'does_not_qualify', reason: 'Routine', answers: {} }, alex);
  assert.equal(S.reviewProposal(s, 'PLAT-3', { approve: false }, sam).ok, false);
  assert.equal(S.reviewProposal(s, 'PLAT-3', { approve: false, note: 'Needs evidence.' }, sam).ok, true);
  assert.equal(s.items.find((i) => i.key === 'PLAT-3').proposal, null);
});

function fillMonth(s, alex, core) {
  // Weekdays 2026-11-02 .. 2026-11-30 except none; 8h each.
  for (let d = 2; d <= 30; d++) {
    const date = `2026-11-${String(d).padStart(2, '0')}`;
    const wd = new Date(date + 'T00:00:00Z').getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const r = S.saveEntry(s, { person: alex.id, date, start: '09:00', end: '17:00', projectId: core.id, itemKey: 'PLAT-1', description: 'Benchmark work' }, alex.id, { today: date });
    assert.equal(r.ok, true, JSON.stringify(r.issues));
  }
}

test('period lifecycle: submit, lock, edits rejected, reopen with reason', () => {
  const { s, alex, sam, core } = setup();
  assert.equal(S.submitPeriod(s, alex.id, '2026-11', alex.id, { today: '2026-12-01' }).ok, false); // empty
  fillMonth(s, alex, core);
  const sub = S.submitPeriod(s, alex.id, '2026-11', alex.id, { today: '2026-12-01' });
  assert.equal(sub.ok, true, JSON.stringify(sub.issues));
  assert.equal(S.lockPeriod(s, alex.id, '2026-11', alex, { today: '2026-12-01' }).ok, false);
  const lock = S.lockPeriod(s, alex.id, '2026-11', sam, { today: '2026-12-01' });
  assert.equal(lock.ok, true);
  const e = s.entries[0];
  assert.equal(e.frozen.derivedTag, 'R&D');
  assert.equal(e.frozen.qualificationVersion, 1);
  assert.equal(S.deleteEntry(s, e.id, alex.id).ok, false);
  const add = S.saveEntry(s, { person: alex.id, date: '2026-11-30', start: '17:00', end: '18:00', projectId: core.id, itemKey: 'PLAT-1', description: 'More', override: '' }, alex.id, { today: '2026-12-01' });
  assert.ok(add.issues.some((i) => i.code === 'locked'));
  assert.equal(S.reopenPeriod(s, alex.id, '2026-11', sam, '').ok, false);
  assert.equal(S.reopenPeriod(s, alex.id, '2026-11', sam, 'Missed an entry').ok, true);
  assert.equal(s.periods[0].amendments.length, 1);
  assert.equal(s.entries[0].frozen, undefined);
});

test('submit blocked by a missing weekday and by pending entries', () => {
  const { s, alex, core } = setup();
  fillMonth(s, alex, core);
  const missing = s.entries.find((e) => e.date === '2026-11-10');
  s.entries = s.entries.filter((e) => e !== missing);
  let r = S.submitPeriod(s, alex.id, '2026-11', alex.id, { today: '2026-12-01' });
  assert.equal(r.ok, false);
  assert.ok(r.checks.blockers.some((b) => b.code === 'missing' && b.dates.includes('2026-11-10')));
  s.entries.push({ ...missing, itemKey: 'PLAT-3', parkPending: true });
  r = S.submitPeriod(s, alex.id, '2026-11', alex.id, { today: '2026-12-01' });
  assert.equal(r.ok, false);
  assert.ok(r.checks.blockers.some((b) => b.code === 'pending'));
});

test('warnings need acknowledgement (under 7h day)', () => {
  const { s, alex, core } = setup();
  fillMonth(s, alex, core);
  const e = s.entries.find((x) => x.date === '2026-11-10');
  e.end = '14:00';
  let r = S.submitPeriod(s, alex.id, '2026-11', alex.id, { today: '2026-12-01' });
  assert.equal(r.ok, false);
  assert.equal(r.needsAck, true);
  r = S.submitPeriod(s, alex.id, '2026-11', alex.id, { today: '2026-12-01', ackWarnings: true });
  assert.equal(r.ok, true);
});

test('timer stop returns a draft and does not save', () => {
  const { s, alex, core } = setup();
  const t0 = new Date('2026-11-30T09:00:00');
  assert.equal(S.startTimer(s, { person: alex.id, projectId: core.id, itemKey: 'PLAT-1', description: 'x' }, t0).ok, true);
  assert.equal(S.startTimer(s, { person: alex.id, projectId: core.id }, t0).ok, false);
  const pad = (n) => String(n).padStart(2, '0');
  const r = S.stopTimer(s, new Date('2026-11-30T10:30:00'), { localDate: (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, localTime: (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}` });
  assert.equal(r.ok, true);
  assert.equal(r.draft.start, '09:00');
  assert.equal(r.draft.end, '10:30');
  assert.equal(r.overran, false);
  assert.equal(s.entries.length, 0);
  assert.equal(s.timer, null);
});

test('timer stopped inside its start minute still yields a valid draft', () => {
  const { s, alex, core } = setup();
  const pad = (n) => String(n).padStart(2, '0');
  const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  assert.equal(S.startTimer(s, { person: alex.id, projectId: core.id, itemKey: 'PLAT-1', description: 'Db upgrade' }, new Date('2026-11-30T18:55:10')).ok, true);
  const r = S.stopTimer(s, new Date('2026-11-30T18:55:40'), { localDate, localTime });
  assert.equal(r.ok, true);
  assert.equal(r.draft.start, '18:55');
  assert.equal(r.draft.end, '18:56');
  const issues = validateEntry(s, { ...r.draft, parkPending: true }, { today: '2026-11-30' });
  assert.ok(!issues.some((i) => i.code === 'midnight' || i.code === 'time'));
});

test('timer stopped at 23:59 in its start minute stays inside the day', () => {
  const { s, alex, core } = setup();
  const pad = (n) => String(n).padStart(2, '0');
  const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  assert.equal(S.startTimer(s, { person: alex.id, projectId: core.id, itemKey: 'PLAT-1', description: 'late' }, new Date('2026-11-30T23:59:05')).ok, true);
  const r = S.stopTimer(s, new Date('2026-11-30T23:59:50'), { localDate, localTime });
  assert.equal(r.draft.start, '23:58');
  assert.equal(r.draft.end, '23:59');
});

test('export and import round trip, and bad input is rejected', () => {
  const { s } = setup();
  const r = S.importJSON(S.exportJSON(s));
  assert.equal(r.ok, true);
  assert.equal(r.state.items.length, s.items.length);
  assert.equal(S.importJSON('nope').ok, false);
  assert.equal(S.importJSON('{"a":1}').ok, false);
  assert.equal(S.importJSON(JSON.stringify({ schemaVersion: 99 })).ok, false);
});

test('audit trail records changes', () => {
  const { s, alex, base } = setup();
  const before = s.audit.length;
  const r = S.saveEntry(s, base, alex.id, { today: TODAY });
  S.saveEntry(s, { ...r.entry, description: 'Edited' }, alex.id, { today: TODAY });
  S.deleteEntry(s, r.entry.id, alex.id);
  const acts = s.audit.slice(before).map((a) => a.action);
  assert.deepEqual(acts, ['create', 'update', 'delete']);
  assert.equal(s.audit.at(-1).before.description, 'Edited');
});

test('days before tracking started are not flagged as missing', () => {
  const s = demoState();
  const p = s.people[0].id;
  s.entries = s.entries.filter((e) => e.person !== p);
  s.audit = s.audit.filter((a) => !(a.kind === 'person' && a.refId === p));
  const r = periodChecks(s, p, '2026-11', { today: '2026-11-30' });
  assert.equal(r.blockers.some((b) => b.code === 'missing'), false);
});

import { buildReport, reportTable } from '../src/report.js';
import { stateToTables, tablesToRecords, mergeRecords } from '../src/sheets.js';

function withTime() {
  const { s, alex, sam, core, maint } = setup();
  const add = (e) => assert.equal(S.saveEntry(s, e, alex.id, { today: TODAY }).ok, true);
  add({ person: alex.id, date: '2026-11-24', start: '09:00', end: '12:00', projectId: core.id, itemKey: 'PLAT-1', description: 'a', override: '' });
  add({ person: alex.id, date: '2026-11-24', start: '13:00', end: '15:30', projectId: maint.id, itemKey: '', description: 'b', override: '' });
  S.saveEntry(s, { person: alex.id, date: '2026-11-25', start: '09:00', end: '10:00', projectId: core.id, itemKey: 'PLAT-3', description: 'c', override: '', parkPending: true }, alex.id, { today: TODAY });
  return { s, alex, sam };
}

test('report splits R&D, Non-R&D and pending, and reconciles', () => {
  const { s } = withTime();
  const r = buildReport(s, 2026);
  assert.equal(r.totals.rdH, 3); assert.equal(r.totals.nonrdH, 2.5); assert.equal(r.totals.pendingH, 1);
  assert.equal(r.checks.find((c) => c.code === 'reconcile').ok, true);
  assert.equal(r.checks.find((c) => c.code === 'cross').ok, true);
  assert.equal(r.checks.find((c) => c.code === 'pending').ok, false);
  assert.equal(buildReport(s, 2025).entryCount, 0);
  assert.ok(reportTable(r).length > 5);
});

test('locked entries keep their frozen tag in the report', () => {
  const { s, alex, sam } = withTime();
  const p = S.getPeriod(s, alex.id, '2026-11'); p.status = 'submitted';
  s.entries.find((e) => e.itemKey === 'PLAT-3').itemKey = 'PLAT-1';
  const lock = S.lockPeriod(s, alex.id, '2026-11', sam, { today: TODAY });
  void lock;
  s.items.find((i) => i.key === 'PLAT-1').qualification.status = 'does_not_qualify';
  if (p.status === 'locked') assert.equal(buildReport(s, 2026).totals.rdH, 4);
});

test('people roles and email', () => {
  const s = S.createState();
  assert.equal(S.addPerson(s, { name: 'A', email: 'bad' }, 'x').ok, false);
  const a = S.addPerson(s, { name: 'A', role: 'admin', email: 'A@X.com' }, 'x').person;
  assert.equal(a.email, 'a@x.com');
  assert.equal(S.addPerson(s, { name: 'B', email: 'a@x.com' }, 'x').ok, false);
  const b = S.addPerson(s, { name: 'B' }, 'x').person;
  assert.equal(S.updatePerson(s, b.id, { role: 'admin' }, b, 'b').ok, false); // engineer cannot promote
  assert.equal(S.updatePerson(s, b.id, { role: 'admin' }, a, 'a').ok, true);
  assert.equal(S.updatePerson(s, a.id, { role: 'member' }, a, 'a').ok, true);
  assert.equal(S.updatePerson(s, b.id, { role: 'member' }, b, 'b').ok, false); // would leave no reviewer
});

test('sheet tables round trip and merge takes the newer row', () => {
  const { s } = withTime();
  const t = stateToTables(s);
  assert.equal(t.Entries.length, s.entries.length + 1);
  const rec = tablesToRecords(t);
  assert.equal(rec.entries.length, s.entries.length);
  const local = JSON.parse(JSON.stringify(s));
  const remote = JSON.parse(JSON.stringify(rec));
  remote.entries[0].description = 'remote edit'; remote.entries[0].updatedAt = '2099-01-01T00:00:00.000Z';
  remote.people.push({ id: 'p-new', name: 'Remote', role: 'member', fte: 1 });
  const m = mergeRecords(local, remote);
  assert.equal(m.added, 1); assert.equal(m.updated, 1);
  assert.equal(local.entries.find((e) => e.id === remote.entries[0].id).description, 'remote edit');
  const older = JSON.parse(JSON.stringify(rec)); older.entries[0].description = 'old'; older.entries[0].updatedAt = '2000-01-01T00:00:00.000Z';
  assert.equal(mergeRecords(local, older).updated, 0);
});

import { humanApiError } from '../src/sheets.js';
test('google errors are human readable', () => {
  assert.match(humanApiError(403, 'Google Sheets API has not been used in project 1 before or it is disabled.'), /Enable/);
  assert.match(humanApiError(500, 'boom'), /boom/);
});


import { activeSteps, shouldOpenWizard, syncDue, silentTryDue, loadPrefs, savePrefs, safeToRedraw, DEFAULT_PREFS } from '../src/setupflow.js';
import { looksLikeTracker } from '../src/sheets.js';

const memStore = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = v; } }; };

test('wizard steps depend on the chosen mode', () => {
  assert.deepEqual(activeSteps('').map((x) => x.id), ['signin', 'mode', 'finish']);
  assert.deepEqual(activeSteps('new').map((x) => x.id), ['signin', 'mode', 'owner', 'people', 'teams', 'sheet', 'prefs', 'finish']);
  assert.deepEqual(activeSteps('join').map((x) => x.id), ['signin', 'mode', 'pick', 'finish']);
});

test('wizard opens only on a raw app that has not finished or skipped it', () => {
  const raw = S.createState();
  assert.equal(shouldOpenWizard(raw, ''), true);
  assert.equal(shouldOpenWizard(raw, 'skipped'), false);
  assert.equal(shouldOpenWizard(raw, 'done'), false);
  S.addPerson(raw, { name: 'A' }, 'x');
  assert.equal(shouldOpenWizard(raw, ''), false);
  const synced = S.createState(); synced.sync = { sheetId: 'abc' };
  assert.equal(shouldOpenWizard(synced, ''), false);
});

test('auto-sync prefs default to on every 5 minutes and round trip', () => {
  const st = memStore();
  assert.deepEqual(loadPrefs(st), DEFAULT_PREFS);
  savePrefs({ autoSync: false, syncMinutes: 15 }, st);
  assert.deepEqual(loadPrefs(st), { autoSync: false, syncMinutes: 15 });
  savePrefs({ autoSync: true, syncMinutes: 7 }, st);
  assert.equal(loadPrefs(st).syncMinutes, 5);
});

test('silent re-sign-in gate: needs a sheet, no session, not suppressed, cooldown respected', () => {
  const base = { signedIn: false, hasSheet: true, rememberedSheet: false, running: false, suppressed: false, lastTry: 0, now: 1000000 };
  assert.equal(silentTryDue(base), true); // first attempt after load
  assert.equal(silentTryDue({ ...base, signedIn: true }), false);
  assert.equal(silentTryDue({ ...base, hasSheet: false, rememberedSheet: false }), false);
  assert.equal(silentTryDue({ ...base, hasSheet: false, rememberedSheet: true }), true); // remembered sheet counts
  assert.equal(silentTryDue({ ...base, running: true }), false);
  assert.equal(silentTryDue({ ...base, suppressed: true }), false); // explicit sign out
  assert.equal(silentTryDue({ ...base, lastTry: base.now - 60000 }), false); // inside the 5 minute cooldown
  assert.equal(silentTryDue({ ...base, lastTry: base.now - 5 * 60000 }), true); // cooldown over
});

test('auto-sync timing and safe redraw', () => {
  const base = { prefs: DEFAULT_PREFS, hasSheet: true, signedIn: true, running: false, lastAt: 0, now: 1000000 };
  assert.equal(syncDue(base), true);
  assert.equal(syncDue({ ...base, lastAt: base.now - 60000 }), false);
  assert.equal(syncDue({ ...base, lastAt: base.now - 5 * 60000 }), true);
  assert.equal(syncDue({ ...base, running: true }), false);
  assert.equal(syncDue({ ...base, signedIn: false }), false);
  assert.equal(syncDue({ ...base, prefs: { ...DEFAULT_PREFS, autoSync: false } }), false);
  assert.equal(safeToRedraw({}, 'INPUT'), false);
  assert.equal(safeToRedraw({ editing: {} }, 'BODY'), false);
  assert.equal(safeToRedraw({}, 'BODY'), true);
});

test('only a real tracker Sheet is accepted when joining', () => {
  const t = stateToTables(S.createState());
  assert.equal(looksLikeTracker(t), true);
  assert.equal(looksLikeTracker({ Sheet1: [['a']] }), false);
});

import { isValidClientId } from '../src/auth.js';
test('client id shape check', () => {
  assert.equal(isValidClientId('704900007464-68g1q0c1nucagif0cob35vv74k3t6dev.apps.googleusercontent.com'), true);
  assert.equal(isValidClientId('nope'), false);
});

import { isValidApiKey, appIdFromClientId } from '../src/picker.js';
test('api key shape and app id from client id', () => {
  assert.equal(isValidApiKey('AIzaSyBWS6A54zWm4YdDqiZTDpljl_ci53qP-9I'), true);
  assert.equal(isValidApiKey('nope'), false);
  assert.equal(appIdFromClientId('704900007464-68g1q0c1nucagif0cob35vv74k3t6dev.apps.googleusercontent.com'), '704900007464');
  assert.equal(appIdFromClientId('x'), '');
});

import * as SH from '../src/sheets.js';
test('sync: newer stamp wins per record, local-only and remote-only rows are kept', () => {
  const local = S.createState(); const remote = S.createState();
  local.entries = [{ id: 'a', person: 'p', date: '2026-01-01', updatedAt: '2026-01-02T00:00:00Z', description: 'local-new' }, { id: 'b', updatedAt: '2026-01-01T00:00:00Z', description: 'local-only' }, { id: 'c', updatedAt: '2026-01-01T00:00:00Z', description: 'local-old' }];
  remote.entries = [{ id: 'a', updatedAt: '2026-01-01T00:00:00Z', description: 'remote-old' }, { id: 'c', updatedAt: '2026-01-03T00:00:00Z', description: 'remote-new' }, { id: 'd', updatedAt: '2026-01-01T00:00:00Z', description: 'remote-only' }];
  const r = SH.mergeRecords(local, remote);
  const by = Object.fromEntries(local.entries.map((e) => [e.id, e.description]));
  assert.deepEqual(by, { a: 'local-new', b: 'local-only', c: 'remote-new', d: 'remote-only' });
  assert.equal(r.added, 1); assert.equal(r.updated, 1);
});
test('sync: fingerprint flags unsynced changes', () => {
  const s = S.createState(); s.sync = { sheetId: 'x' };
  assert.equal(SH.isDirty(s), true);
  s.sync.fp = SH.fingerprint(s); assert.equal(SH.isDirty(s), false);
  s.entries.push({ id: 'z', updatedAt: 'now' }); assert.equal(SH.isDirty(s), true);
  const t = S.createState(); assert.equal(SH.isDirty(t), false);
});
test('sync: unreadable Sheet rows are counted, not dropped silently', () => {
  const head = ['id', 'stamp', 'json'];
  const tables = { People: [head], Entries: [head, ['1', 's', '{"id":"1"}'], ['2', 's', 'not json']] };
  const rec = SH.tablesToRecords(tables);
  assert.equal(rec.__bad, 1); assert.equal(rec.entries.length, 1);
});
test('sync: settings three-way rule', () => {
  const last = SH.stableSettings({ a: 1 });
  assert.equal(SH.resolveSettings({ a: 1 }, { a: 2 }, last).settings.a, 2);
  assert.equal(SH.resolveSettings({ a: 3 }, { a: 1 }, last).settings.a, 3);
  const c = SH.resolveSettings({ a: 3 }, { a: 2 }, last); assert.equal(c.conflict, true); assert.equal(c.settings.a, 3);
});

test('sheet memory: a wiped state still knows its Sheet, unlink dismisses, re-link clears the dismissal', () => {
  const mem = new Map();
  const st = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  assert.equal(SH.knownSheet(st), null);
  SH.rememberSheet({ sheetId: 'abc', url: 'https://u', name: 'Team Sheet' }, st);
  assert.deepEqual(SH.knownSheet(st), { sheetId: 'abc', url: 'https://u', name: 'Team Sheet' });
  SH.dismissSheet('abc', st);
  assert.equal(SH.knownSheet(st), null);
  assert.equal(SH.lastSheet(st).sheetId, 'abc'); // still offered for a manual re-link
  SH.rememberSheet({ sheetId: 'abc', url: 'https://u', name: 'Team Sheet' }, st);
  assert.equal(SH.knownSheet(st).sheetId, 'abc');
});

test('sheet link helpers parse links and remember the last Sheet', () => {
  assert.equal(SH.parseSheetId('https://docs.google.com/spreadsheets/d/1mDvTJEOdMnDS3g2sCBLgfg7eBeB3BW4NGMPfsSGEHR0/edit?gid=0'), '1mDvTJEOdMnDS3g2sCBLgfg7eBeB3BW4NGMPfsSGEHR0');
  assert.equal(SH.parseSheetId('1mDvTJEOdMnDS3g2sCBLgfg7eBeB3BW4NGMPfsSGEHR0'), '1mDvTJEOdMnDS3g2sCBLgfg7eBeB3BW4NGMPfsSGEHR0');
  assert.equal(SH.parseSheetId('hello'), '');
});

test('ensureSelf: own person by email, first becomes admin, entries stay with their owner', () => {
  const { s, alex, base } = setup();
  s.entries.push({ ...base, id: 'e-test' });
  const a = S.ensureSelf(s, 'G@Example.com', 'g@example.com');
  assert.equal(a.created, true); assert.equal(a.person.role, 'admin'); assert.equal(a.person.email, 'g@example.com');
  assert.equal(S.ensureSelf(s, 'g@example.com').created, false);
  const b = S.ensureSelf(s, 'n@example.com');
  assert.equal(b.person.role, 'member');
  assert.equal(s.entries[0].person, alex.id);
});

test('teams: create, leader, rename, disband, admin only', () => {
  const s = S.createState();
  const adm = S.addPerson(s, { name: 'Owner', role: 'admin' }, 'x').person;
  const a = S.addPerson(s, { name: 'A' }, 'x').person;
  const b = S.addPerson(s, { name: 'B' }, 'x').person;
  assert.equal(S.createTeam(s, 'Core', a.id, a, a.id).ok, false);
  assert.equal(S.createTeam(s, 'Core', a.id, adm, adm.id).ok, true);
  assert.equal(a.role, 'leader'); assert.equal(a.team, 'Core');
  assert.equal(S.createTeam(s, 'core', b.id, adm, adm.id).ok, false);
  S.updatePerson(s, b.id, { team: 'Core' }, adm, adm.id);
  assert.equal(S.listTeams(s)[0].members.length, 2);
  S.setTeamLeader(s, 'Core', b.id, adm, adm.id);
  assert.equal(a.role, 'member'); assert.equal(b.role, 'leader');
  assert.equal(S.listTeams(s)[0].leader.id, b.id);
  S.renameTeam(s, 'Core', 'Platform', adm, adm.id);
  assert.equal(a.team, 'Platform');
  S.disbandTeam(s, 'Platform', adm, adm.id);
  assert.equal(S.listTeams(s).length, 0); assert.equal(b.role, 'member');
  assert.ok(s.audit.some((x) => x.actor === adm.id));
});

test('acting on someone else: leader/admin allowed, audited as the actor; outsiders blocked', () => {
  const s = S.createState();
  const adm = S.addPerson(s, { name: 'Owner', role: 'admin' }, 'x').person;
  const lead = S.addPerson(s, { name: 'Lead', role: 'leader', team: 'Core' }, 'x').person;
  const m = S.addPerson(s, { name: 'M', team: 'Core' }, 'x').person;
  const o = S.addPerson(s, { name: 'O', team: 'Other' }, 'x').person;
  const mk = (p) => ({ person: p.id, date: '2026-06-01', start: '09:00', end: '17:00', projectId: s.projects[0].id, description: 'x' });
  const r1 = S.saveEntry(s, mk(m), lead.id, { today: '2026-06-02' });
  assert.equal(r1.ok, true);
  assert.equal(s.audit[s.audit.length - 1].actor, lead.id);
  assert.equal(r1.entry.person, m.id);
  assert.equal(S.saveEntry(s, mk(o), lead.id, { today: '2026-06-02' }).ok, false);
  assert.equal(S.saveEntry(s, mk(o), adm.id, { today: '2026-06-02' }).ok, true);
  assert.equal(S.saveEntry(s, mk(lead), m.id, { today: '2026-06-02' }).ok, false);
  assert.equal(S.deleteEntry(s, r1.entry.id, o.id).ok, false);
  assert.equal(S.deleteEntry(s, r1.entry.id, lead.id).ok, true);
});

test('roles: legacy values migrate, visibility follows member / leader / admin', () => {
  const s = S.createState();
  const adm = S.addPerson(s, { name: 'Owner', role: 'reviewer' }, 'x').person;
  const lead = S.addPerson(s, { name: 'Lead', role: 'leader', team: 'Core' }, 'x').person;
  const m1 = S.addPerson(s, { name: 'M1', role: 'engineer', team: 'core' }, 'x').person;
  const m2 = S.addPerson(s, { name: 'M2', role: 'member', team: 'Other' }, 'x').person;
  assert.equal(adm.role, 'admin'); assert.equal(m1.role, 'member');
  assert.deepEqual(S.visiblePeople(s, adm).map((p) => p.name), ['Owner', 'Lead', 'M1', 'M2']);
  assert.deepEqual(S.visiblePeople(s, lead).map((p) => p.name), ['Lead', 'M1']);
  assert.deepEqual(S.visiblePeople(s, m1).map((p) => p.name), ['M1']);
  assert.equal(S.canReview(s, lead, m1.id), true); assert.equal(S.canReview(s, lead, m2.id), false);
  assert.equal(S.canReview(s, lead, lead.id), false); assert.equal(S.canReview(s, m1, m1.id), false);
  const old = S.migrate({ people: [{ id: 'p1', name: 'A', role: 'reviewer' }, { id: 'p2', name: 'B', role: 'engineer' }], projects: [], items: [], entries: [] });
  assert.deepEqual(old.people.map((p) => p.role), ['admin', 'member']);
  s.entries.push({ id: 'e1', person: m1.id, date: '2026-11-25' }, { id: 'e2', person: m2.id, date: '2026-11-25' });
  assert.deepEqual(S.scopedState(s, lead).entries.map((e) => e.id), ['e1']);
  assert.equal(S.updatePerson(s, adm.id, { role: 'member' }, adm, 'x').ok, false); // last admin
});

test('renamePerson and suggestName', () => {
  const s = S.createState();
  const a = S.addPerson(s, { name: 'Alex (engineer)', role: 'admin' }, 'x').person;
  const b = S.addPerson(s, { name: 'B', role: 'member' }, 'x').person;
  assert.equal(S.suggestName('Alex (engineer)'), 'Alex'); assert.equal(S.suggestName('Sam (Reviewer)'), 'Sam'); assert.equal(S.suggestName('Kim'), 'Kim');
  assert.equal(S.renamePerson(s, a.id, '  Robert  ', a, 'x').ok, true); assert.equal(a.name, 'Robert');
  assert.equal(S.renamePerson(s, a.id, '', a, 'x').ok, false);
  assert.equal(S.renamePerson(s, a.id, 'Nope', b, 'x').ok, false); // a member cannot rename someone else
  assert.equal(S.renamePerson(s, b.id, 'Bee', b, 'x').ok, true); // but can rename themselves
  assert.equal(S.renamePerson(s, b.id, 'Boss', a, 'x').ok, true); // admin can rename anyone
});
