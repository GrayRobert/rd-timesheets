// State, actions, audit trail, persistence. Every action returns { ok, issues?, ... } and never throws on user error.
import { CATEGORY_KEYS, SYSTEM_PROJECTS, DEFAULT_SETTINGS, STATUS, newId, deriveEntry } from './rules.js';
import { validateEntry, hasErrors, entryMinutes, validateQualification, periodChecks } from './validate.js';
import { isValidDate, monthOf, monthRange, toMinutes, fromMinutes } from './dates.js';

export const SCHEMA_VERSION = 1;
const KEY = 'rdts.state.v1';

export function createState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    people: [],
    projects: SYSTEM_PROJECTS.map((p) => ({ ...p, billable: false, archived: false })),
    items: [],
    entries: [],
    leave: [],
    holidays: [],
    periods: [],
    audit: [],
    timer: null,
    sync: null,
  };
}

// Roles: member sees only their own entries, leader also sees their team, admin (owner) sees everything.
// Old data used engineer and reviewer: engineer becomes member, reviewer becomes admin.
export const ROLES = ['member', 'leader', 'admin'];
export const normRole = (r) => (r === 'reviewer' ? 'admin' : r === 'engineer' ? 'member' : ROLES.includes(r) ? r : 'member');
export const normTeam = (t) => String(t || '').trim();
const sameTeam = (a, b) => !!normTeam(a.team) && normTeam(a.team).toLowerCase() === normTeam(b.team).toLowerCase();
// Who this person may see: admin everyone, leader themselves and their team, member only themselves.
export function visiblePeople(state, viewer) {
  if (!viewer) return [];
  if (viewer.role === 'admin') return state.people.slice();
  if (viewer.role === 'leader') return state.people.filter((p) => p.id === viewer.id || sameTeam(p, viewer));
  return state.people.filter((p) => p.id === viewer.id);
}
export const canSee = (state, viewer, personId) => visiblePeople(state, viewer).some((p) => p.id === personId);
// Who may approve or return someone's period: admin for anyone, a leader for others in their team.
export function canReview(state, reviewer, personId) {
  if (!reviewer) return false;
  if (reviewer.role === 'admin') return true;
  const p = state.people.find((x) => x.id === personId);
  return reviewer.role === 'leader' && !!p && p.id !== reviewer.id && sameTeam(p, reviewer);
}
export function scopedState(state, viewer) {
  const ids = new Set(visiblePeople(state, viewer).map((p) => p.id));
  return { ...state, people: state.people.filter((p) => ids.has(p.id)), entries: state.entries.filter((e) => ids.has(e.person)), periods: state.periods.filter((x) => ids.has(x.person)), leave: state.leave.filter((l) => ids.has(l.person)), audit: state.audit.filter((a) => ids.has(a.actor)) };
}

export function migrate(raw) {
  const s = { ...createState(), ...raw };
  s.people = (s.people || []).map((p) => ({ ...p, role: normRole(p.role) }));
  s.settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
  for (const sp of SYSTEM_PROJECTS) if (!s.projects.some((p) => p.id === sp.id)) s.projects.push({ ...sp, billable: false, archived: false });
  s.schemaVersion = SCHEMA_VERSION;
  return s;
}

export function exportJSON(state) { return JSON.stringify(state, null, 2); }

export function importJSON(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'That file is not valid JSON.' }; }
  if (!raw || typeof raw !== 'object' || typeof raw.schemaVersion !== 'number') return { ok: false, error: 'This does not look like an rd-timesheets export.' };
  if (raw.schemaVersion > SCHEMA_VERSION) return { ok: false, error: 'This export is from a newer version of the app.' };
  for (const k of ['people', 'projects', 'items', 'entries']) if (!Array.isArray(raw[k])) return { ok: false, error: `Missing list: ${k}.` };
  return { ok: true, state: migrate(raw) };
}

export function load(storage = globalThis.localStorage) {
  try { const t = storage.getItem(KEY); if (t) { const r = importJSON(t); if (r.ok) return r.state; } } catch { /* ignore */ }
  return createState();
}
export function save(state, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, exportJSON(state)); } catch { /* storage full or blocked */ }
}

export function audit(state, actor, action, kind, refId, before, after, now = new Date()) {
  state.audit.push({ id: newId('au'), ts: now.toISOString(), actor: actor || 'system', action, kind, refId, before: before ?? null, after: after ?? null });
}

const clone = (o) => JSON.parse(JSON.stringify(o));
const nowIso = (now) => now.toISOString();

// ---- people, projects, items, leave, holidays ----

export function addPerson(state, { name, role = 'member', fte = 1, email = '', team = '' }, actor) {
  name = (name || '').trim();
  email = (email || '').trim().toLowerCase();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, issues: [{ level: 'error', msg: 'That email address does not look right.' }] };
  if (email && state.people.some((p) => p.email === email)) return { ok: false, issues: [{ level: 'error', msg: 'Another person already has that email.' }] };
  if (!name) return { ok: false, issues: [{ level: 'error', msg: 'Name is required.' }] };
  role = normRole(role);
  const p = { id: newId('p'), name, role, fte: Number(fte) || 1, createdAt: new Date().toISOString(), ...(email ? { email } : {}), ...(normTeam(team) ? { team: normTeam(team) } : {}) };
  state.people.push(p);
  audit(state, actor, 'create', 'person', p.id, null, p);
  return { ok: true, person: p };
}

// Changing a role or email. When someone is signed in, only an admin may do it (`by` is the signed-in person).
export function updatePerson(state, id, { email, role, team }, by, actor) {
  const p = state.people.find((x) => x.id === id);
  if (!p) return { ok: false, issues: [{ level: 'error', msg: 'Unknown person.' }] };
  if (by !== undefined && (!by || by.role !== 'admin')) return { ok: false, issues: [{ level: 'error', msg: 'Only an admin can change people.' }] };
  const before = clone(p);
  if (email !== undefined) {
    const e = (email || '').trim().toLowerCase();
    if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return { ok: false, issues: [{ level: 'error', msg: 'That email address does not look right.' }] };
    if (e && state.people.some((x) => x.id !== id && x.email === e)) return { ok: false, issues: [{ level: 'error', msg: 'Another person already has that email.' }] };
    if (e) p.email = e; else delete p.email;
  }
  if (role !== undefined) {
    role = normRole(role);
    if (p.role === 'admin' && role !== 'admin' && state.people.filter((x) => x.role === 'admin').length < 2) return { ok: false, issues: [{ level: 'error', msg: 'Keep at least one admin.' }] };
    p.role = role;
  }
  if (team !== undefined) { if (normTeam(team)) p.team = normTeam(team); else delete p.team; }
  p.updatedAt = new Date().toISOString();
  audit(state, actor, 'update', 'person', id, before, clone(p));
  return { ok: true, person: p };
}

// Rename a person. A signed-in admin may rename anyone, anyone may rename themselves (`by` is the signed-in person).
export function renamePerson(state, id, name, by, actor) {
  const p = state.people.find((x) => x.id === id);
  if (!p) return { ok: false, issues: [{ level: 'error', msg: 'Unknown person.' }] };
  name = (name || '').trim();
  if (!name) return { ok: false, issues: [{ level: 'error', msg: 'Name is required.' }] };
  if (by !== undefined && (!by || (by.role !== 'admin' && by.id !== id))) return { ok: false, issues: [{ level: 'error', msg: 'Only an admin can rename other people.' }] };
  if (name === p.name) return { ok: true, person: p };
  const before = clone(p);
  p.name = name; p.updatedAt = new Date().toISOString();
  audit(state, actor, 'rename', 'person', id, before, clone(p));
  return { ok: true, person: p };
}
// Names carried over from old data can end in " (engineer)" or " (reviewer)". Suggest the name without it.
export const suggestName = (n) => String(n || '').replace(/\s*\((engineer|reviewer|member|admin|leader)\)\s*$/i, '').trim() || String(n || '');

// ---- teams: a team is a name plus one leader. Everyone whose person.team matches the name is a member. ----
const adminOnly = (by) => (by !== undefined && (!by || by.role !== 'admin') ? { ok: false, issues: [{ level: 'error', msg: 'Only an admin can manage teams.' }] } : null);
const teamKey = (t) => normTeam(t).toLowerCase();
export function listTeams(state) {
  const map = new Map();
  for (const p of state.people) {
    const k = teamKey(p.team); if (!k) continue;
    if (!map.has(k)) map.set(k, { name: normTeam(p.team), leader: null, members: [] });
    const t = map.get(k); t.members.push(p);
    if (p.role === 'leader' && !t.leader) t.leader = p;
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export function setTeamLeader(state, name, personId, by, actor) {
  const bad = adminOnly(by); if (bad) return bad;
  const key = teamKey(name);
  const np = state.people.find((p) => p.id === personId);
  if (!key || !np) return { ok: false, issues: [{ level: 'error', msg: 'Pick a person to lead the team.' }] };
  const now = new Date().toISOString();
  for (const p of state.people) {
    if (p.id !== np.id && teamKey(p.team) === key && p.role === 'leader') { const b = clone(p); p.role = 'member'; p.updatedAt = now; audit(state, actor, 'update', 'person', p.id, b, clone(p)); }
  }
  const b = clone(np);
  np.team = normTeam(name); if (np.role === 'member') np.role = 'leader'; np.updatedAt = now;
  audit(state, actor, 'update', 'person', np.id, b, clone(np));
  return { ok: true, person: np };
}
export function createTeam(state, name, leaderId, by, actor) {
  const bad = adminOnly(by); if (bad) return bad;
  name = normTeam(name);
  if (!name) return { ok: false, issues: [{ level: 'error', msg: 'Team name is required.' }] };
  if (listTeams(state).some((t) => teamKey(t.name) === teamKey(name))) return { ok: false, issues: [{ level: 'error', msg: 'That team already exists.' }] };
  return setTeamLeader(state, name, leaderId, by, actor);
}
export function renameTeam(state, oldName, newName, by, actor) {
  const bad = adminOnly(by); if (bad) return bad;
  newName = normTeam(newName);
  if (!newName) return { ok: false, issues: [{ level: 'error', msg: 'Team name is required.' }] };
  if (teamKey(newName) !== teamKey(oldName) && listTeams(state).some((t) => teamKey(t.name) === teamKey(newName))) return { ok: false, issues: [{ level: 'error', msg: 'That team already exists.' }] };
  const now = new Date().toISOString();
  for (const p of state.people) if (teamKey(p.team) === teamKey(oldName)) { const b = clone(p); p.team = newName; p.updatedAt = now; audit(state, actor, 'update', 'person', p.id, b, clone(p)); }
  return { ok: true };
}
export function disbandTeam(state, name, by, actor) {
  const bad = adminOnly(by); if (bad) return bad;
  const now = new Date().toISOString();
  for (const p of state.people) if (teamKey(p.team) === teamKey(name)) { const b = clone(p); delete p.team; if (p.role === 'leader') p.role = 'member'; p.updatedAt = now; audit(state, actor, 'update', 'person', p.id, b, clone(p)); }
  return { ok: true };
}

// The signed-in person is always themselves. With no person for their email, they get their own record.
// The first person with an email becomes the admin (owner).
export function ensureSelf(state, email, actor) {
  email = (email || '').trim().toLowerCase();
  if (!email) return { ok: false, issues: [{ level: 'error', msg: 'No email.' }] };
  const have = state.people.find((p) => p.email === email);
  if (have) return { ok: true, person: have, created: false };
  const first = !state.people.some((p) => p.role === 'admin' && p.email);
  const r = addPerson(state, { name: email.split('@')[0], role: first ? 'admin' : 'member', email }, actor || email);
  return r.ok ? { ...r, created: true } : r;
}

// May `by` change this person's time? Themselves, an admin, or the leader of their team.
export function canManage(state, by, personId) {
  if (!by) return false;
  if (by.id === personId) return true;
  return canReview(state, by, personId);
}
function actorBlocked(state, actor, personId) {
  const by = state.people.find((p) => p.id === actor);
  if (by && !canManage(state, by, personId)) return { ok: false, issues: [{ level: 'error', msg: 'You can only change your own time, or your team\'s if you lead it.' }] };
  return null;
}

export function addProject(state, { name, category }, actor) {
  name = (name || '').trim();
  if (!name) return { ok: false, issues: [{ level: 'error', msg: 'Project name is required.' }] };
  if (!CATEGORY_KEYS.includes(category)) return { ok: false, issues: [{ level: 'error', msg: 'Pick one of the five categories.' }] };
  if (state.projects.some((p) => p.name.toLowerCase() === name.toLowerCase())) return { ok: false, issues: [{ level: 'error', msg: 'A project with that name exists.' }] };
  const p = { id: newId('pr'), name, category, billable: category === 'rd' || category === 'nonrd', archived: false };
  state.projects.push(p);
  audit(state, actor, 'create', 'project', p.id, null, p);
  return { ok: true, project: p };
}

export function addItem(state, { key, title, projectId }, actor) {
  key = (key || '').trim(); title = (title || '').trim();
  const issues = [];
  if (!key) issues.push({ level: 'error', msg: 'Key is required.' });
  if (!title) issues.push({ level: 'error', msg: 'Title is required.' });
  if (state.items.some((i) => i.key.toLowerCase() === key.toLowerCase())) issues.push({ level: 'error', msg: `Work item ${key} already exists.` });
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) issues.push({ level: 'error', msg: 'Pick a project.' });
  else if (project.category !== 'rd') issues.push({ level: 'error', msg: 'Work items are only needed on R&D-eligible projects.' });
  if (issues.length) return { ok: false, issues };
  const item = {
    key, title, projectId,
    qualification: { status: STATUS.NEEDS_REVIEW, version: 0, reason: '', answers: {}, decidedBy: null, decidedAt: null, caseRef: '' },
    proposal: null, history: [], challenges: [],
  };
  state.items.push(item);
  audit(state, actor, 'create', 'item', key, null, { key, title, projectId });
  return { ok: true, item };
}

// A member or leader proposes. An admin decides. An admin's own proposal is decided directly.
export function proposeQualification(state, key, input, person, now = new Date()) {
  const item = state.items.find((i) => i.key === key);
  if (!item) return { ok: false, issues: [{ level: 'error', msg: 'Unknown work item.' }] };
  const issues = validateQualification(input);
  if (hasErrors(issues)) return { ok: false, issues };
  const proposal = { status: input.status, reason: (input.reason || '').trim(), answers: { ...input.answers }, by: person.id, at: nowIso(now) };
  if (person.role === 'admin') return decideInternal(state, item, proposal, person, now);
  item.proposal = proposal;
  audit(state, person.id, 'propose', 'item', key, null, proposal, now);
  return { ok: true, item };
}

function decideInternal(state, item, proposal, reviewer, now) {
  const before = clone(item.qualification);
  if (before.version > 0) item.history.push(before);
  item.qualification = {
    status: proposal.status, version: before.version + 1, reason: proposal.reason, answers: proposal.answers,
    decidedBy: reviewer.id, decidedAt: nowIso(now), caseRef: before.caseRef || '',
  };
  item.proposal = null;
  audit(state, reviewer.id, 'decide', 'item', item.key, before, item.qualification, now);
  const affected = state.entries.filter((e) => e.itemKey === item.key).length;
  return { ok: true, item, affectedEntries: affected };
}

export function reviewProposal(state, key, { approve, note }, reviewer, now = new Date()) {
  if (reviewer.role !== 'admin') return { ok: false, issues: [{ level: 'error', msg: 'Only an admin can approve or challenge.' }] };
  const item = state.items.find((i) => i.key === key);
  if (!item || !item.proposal) return { ok: false, issues: [{ level: 'error', msg: 'Nothing to review.' }] };
  if (approve) return decideInternal(state, item, item.proposal, reviewer, now);
  if (!(note || '').trim()) return { ok: false, issues: [{ level: 'error', msg: 'A challenge needs a note.' }] };
  const ch = { by: reviewer.id, at: nowIso(now), note: note.trim(), proposal: item.proposal };
  item.challenges.push(ch);
  item.proposal = null;
  audit(state, reviewer.id, 'challenge', 'item', key, null, ch, now);
  return { ok: true, item };
}

export function addLeave(state, { person, date, type = 'annual leave', hours }, actor, now = new Date()) {
  if (!state.people.some((p) => p.id === person)) return { ok: false, issues: [{ level: 'error', msg: 'Pick a person.' }] };
  if (!isValidDate(date)) return { ok: false, issues: [{ level: 'error', msg: 'Enter a valid date.' }] };
  if (state.leave.some((l) => l.person === person && l.date === date)) return { ok: false, issues: [{ level: 'error', msg: 'Leave is already recorded for that day.' }] };
  const hrs = Number(hours) || state.settings.expectedHours;
  const l = { id: newId('lv'), person, date, type, hours: hrs };
  const period = state.periods.find((x) => x.person === person && date >= x.from && date <= x.to);
  if (period && period.status !== 'open') return { ok: false, issues: [{ level: 'error', msg: 'That period is submitted or locked.' }] };
  state.leave.push(l);
  // Generate the Off entry so nobody types leave by hand.
  const off = {
    id: newId('e'), person, date, start: '', end: '', minutes: Math.round(hrs * 60), projectId: 'sys-leave', itemKey: '',
    description: type, override: '', source: 'leave', leaveId: l.id, createdAt: nowIso(now), updatedAt: nowIso(now),
  };
  state.entries.push(off);
  audit(state, actor, 'create', 'leave', l.id, null, l, now);
  return { ok: true, leave: l, entry: off };
}

export function removeLeave(state, id, actor, now = new Date()) {
  const l = state.leave.find((x) => x.id === id);
  if (!l) return { ok: false, issues: [{ level: 'error', msg: 'Unknown leave.' }] };
  const period = state.periods.find((x) => x.person === l.person && l.date >= x.from && l.date <= x.to);
  if (period && period.status !== 'open') return { ok: false, issues: [{ level: 'error', msg: 'That period is submitted or locked.' }] };
  state.leave = state.leave.filter((x) => x.id !== id);
  const gone = state.entries.filter((e) => e.leaveId === id);
  state.entries = state.entries.filter((e) => e.leaveId !== id);
  audit(state, actor, 'delete', 'leave', id, { leave: l, entries: gone }, null, now);
  return { ok: true };
}

export function addHoliday(state, { date, name }, actor) {
  if (!isValidDate(date)) return { ok: false, issues: [{ level: 'error', msg: 'Enter a valid date.' }] };
  if (state.holidays.some((h) => h.date === date)) return { ok: false, issues: [{ level: 'error', msg: 'That date is already a holiday.' }] };
  const h = { date, name: (name || 'Public holiday').trim() };
  state.holidays.push(h);
  audit(state, actor, 'create', 'holiday', date, null, h);
  return { ok: true };
}

export function removeHoliday(state, date, actor) {
  const h = state.holidays.find((x) => x.date === date);
  state.holidays = state.holidays.filter((x) => x.date !== date);
  audit(state, actor, 'delete', 'holiday', date, h, null);
  return { ok: true };
}

// ---- entries ----

function normaliseEntry(raw) {
  const e = { ...raw };
  e.start = e.start || ''; e.end = e.end || '';
  if (e.start && e.end) e.minutes = toMinutes(e.end) - toMinutes(e.start);
  return e;
}

export function saveEntry(state, raw, actor, { today, now = new Date() } = {}) {
  const e = normaliseEntry(raw);
  const existing = e.id ? state.entries.find((x) => x.id === e.id) : null;
  const blocked = actorBlocked(state, actor, existing ? existing.person : e.person) || (existing && e.person !== existing.person ? actorBlocked(state, actor, e.person) : null);
  if (blocked) return blocked;
  const issues = validateEntry(state, e, { today, exceptId: e.id });
  if (existing) {
    const per = state.periods.find((x) => x.person === existing.person && existing.date >= x.from && existing.date <= x.to);
    if (per && per.status !== 'open') issues.push({ level: 'error', code: 'locked', msg: 'This period is submitted or locked.' });
  }
  if (hasErrors(issues)) return { ok: false, issues };
  if (existing) {
    const before = clone(existing);
    Object.assign(existing, e, { updatedAt: nowIso(now) });
    audit(state, actor, 'update', 'entry', existing.id, before, clone(existing), now);
    return { ok: true, entry: existing, issues };
  }
  const entry = { ...e, id: newId('e'), source: e.source || 'manual', createdAt: nowIso(now), updatedAt: nowIso(now) };
  state.entries.push(entry);
  audit(state, actor, 'create', 'entry', entry.id, null, clone(entry), now);
  return { ok: true, entry, issues };
}

export function deleteEntry(state, id, actor, now = new Date()) {
  const e = state.entries.find((x) => x.id === id);
  if (!e) return { ok: false, issues: [{ level: 'error', msg: 'Unknown entry.' }] };
  { const blocked = actorBlocked(state, actor, e.person); if (blocked) return blocked; }
  const per = state.periods.find((x) => x.person === e.person && e.date >= x.from && e.date <= x.to);
  if (per && per.status !== 'open') return { ok: false, issues: [{ level: 'error', msg: 'This period is submitted or locked.' }] };
  if (e.leaveId) return { ok: false, issues: [{ level: 'error', msg: 'Remove the leave record instead.' }] };
  state.entries = state.entries.filter((x) => x.id !== id);
  audit(state, actor, 'delete', 'entry', id, clone(e), null, now);
  return { ok: true };
}

// ---- timer ----

export function startTimer(state, { person, projectId, itemKey, description }, now = new Date(), today) {
  if (state.timer) return { ok: false, issues: [{ level: 'error', msg: 'A timer is already running.' }] };
  if (!state.people.some((p) => p.id === person)) return { ok: false, issues: [{ level: 'error', msg: 'Pick a person.' }] };
  if (!state.projects.some((p) => p.id === projectId)) return { ok: false, issues: [{ level: 'error', msg: 'Pick a project first.' }] };
  state.timer = { person, projectId, itemKey: itemKey || '', description: description || '', startedAt: now.toISOString() };
  audit(state, person, 'start', 'timer', person, null, state.timer, now);
  return { ok: true };
}

export function timerElapsedMinutes(state, now = new Date()) {
  if (!state.timer) return 0;
  return Math.floor((now - new Date(state.timer.startedAt)) / 60000);
}

// Stopping never saves directly. It hands back a prefilled entry so the rules run before it is stored.
export function stopTimer(state, now = new Date(), { localDate, localTime }) {
  const t = state.timer;
  if (!t) return { ok: false, issues: [{ level: 'error', msg: 'No timer is running.' }] };
  const started = new Date(t.startedAt);
  const sameDay = localDate(started) === localDate(now);
  // Times are kept to the minute, so a timer stopped inside its start minute would give
  // end == start and fail validation. Nudge the pair into a valid one-minute window.
  let start = localTime(started);
  let end = sameDay ? localTime(now) : '23:59';
  if (end <= start) {
    if (toMinutes(start) < 1439) end = fromMinutes(toMinutes(start) + 1);
    else start = fromMinutes(toMinutes(start) - 1);
  }
  const draft = {
    person: t.person, projectId: t.projectId, itemKey: t.itemKey, description: t.description,
    date: localDate(started), start,
    end, source: 'timer', override: '',
  };
  const overran = (now - started) / 3600000 > state.settings.timerLimitHours || !sameDay;
  audit(state, t.person, 'stop', 'timer', t.person, t, null, now);
  state.timer = null;
  return { ok: true, draft, overran };
}

export function discardTimer(state, actor, now = new Date()) {
  const t = state.timer; state.timer = null;
  if (t) audit(state, actor, 'discard', 'timer', t.person, t, null, now);
  return { ok: true };
}

// Quick lunch: one per day, project Personal.
export function lunchDraft(person, date) {
  return { person, date, start: '12:30', end: '13:30', projectId: 'sys-personal', itemKey: '', description: 'Lunch', override: '', source: 'manual' };
}

// ---- periods ----

export function getPeriod(state, person, ym, create = true) {
  let p = state.periods.find((x) => x.person === person && x.month === ym);
  if (!p && create) {
    const { from, to } = monthRange(ym);
    p = { id: `${person}:${ym}`, person, month: ym, from, to, status: 'open', submittedAt: null, approvedBy: null, approvedAt: null, ack: [], amendments: [] };
    state.periods.push(p);
  }
  return p || { status: 'open', person, month: ym, ...monthRange(ym) };
}

export function submitPeriod(state, person, ym, actor, { today, ackWarnings = false, now = new Date() } = {}) {
  const p = getPeriod(state, person, ym);
  if (p.status !== 'open') return { ok: false, issues: [{ level: 'error', msg: `Period is already ${p.status}.` }] };
  const checks = periodChecks(state, person, ym, { today });
  if (checks.blockers.length) return { ok: false, checks, issues: checks.blockers.map((b) => ({ level: 'error', msg: b.msg })) };
  if (checks.warnings.length && !ackWarnings) return { ok: false, needsAck: true, checks, issues: [{ level: 'warn', msg: 'Confirm the flagged days before submitting.' }] };
  p.status = 'submitted'; p.submittedAt = nowIso(now); p.ack = checks.warnings.map((w) => w.msg);
  audit(state, actor, 'submit', 'period', p.id, null, { warningsAcknowledged: p.ack }, now);
  return { ok: true, period: p, checks };
}

export function returnPeriod(state, person, ym, reviewer, note, now = new Date()) {
  if (!canReview(state, reviewer, person)) return { ok: false, issues: [{ level: 'error', msg: 'Only an admin or the team leader can return a period.' }] };
  const p = getPeriod(state, person, ym, false);
  if (p.status !== 'submitted') return { ok: false, issues: [{ level: 'error', msg: 'Only a submitted period can be returned.' }] };
  if (!(note || '').trim()) return { ok: false, issues: [{ level: 'error', msg: 'Say what needs fixing.' }] };
  p.status = 'open';
  audit(state, reviewer.id, 'return', 'period', p.id, null, { note: note.trim() }, now);
  return { ok: true, period: p };
}

// Locking freezes the derived tag and the qualification version on each entry.
export function lockPeriod(state, person, ym, reviewer, { today, now = new Date() } = {}) {
  if (!canReview(state, reviewer, person)) return { ok: false, issues: [{ level: 'error', msg: 'Only an admin or the team leader can approve and lock a period.' }] };
  const p = getPeriod(state, person, ym, false);
  if (p.status !== 'submitted') return { ok: false, issues: [{ level: 'error', msg: 'Only a submitted period can be locked.' }] };
  const checks = periodChecks(state, person, ym, { today });
  if (checks.blockers.some((b) => b.code === 'pending')) return { ok: false, checks, issues: [{ level: 'error', msg: 'Pending entries block locking. Review the work items first.' }] };
  for (const e of state.entries.filter((x) => x.person === person && x.date >= p.from && x.date <= p.to)) {
    const d = deriveEntry(state, e);
    e.frozen = {
      derivedTag: d.tag, category: d.category, billable: d.billable,
      qualificationVersion: d.item ? d.item.qualification.version : null, minutes: entryMinutes(e),
    };
  }
  p.status = 'locked'; p.approvedBy = reviewer.id; p.approvedAt = nowIso(now);
  audit(state, reviewer.id, 'lock', 'period', p.id, null, { approvedAt: p.approvedAt }, now);
  return { ok: true, period: p };
}

// Reopening is an amendment: it is recorded with a reason and the frozen values are kept in the audit.
export function reopenPeriod(state, person, ym, reviewer, reason, now = new Date()) {
  if (!canReview(state, reviewer, person)) return { ok: false, issues: [{ level: 'error', msg: 'Only an admin or the team leader can reopen a period.' }] };
  const p = getPeriod(state, person, ym, false);
  if (p.status !== 'locked') return { ok: false, issues: [{ level: 'error', msg: 'Only a locked period can be reopened.' }] };
  if (!(reason || '').trim()) return { ok: false, issues: [{ level: 'error', msg: 'A reopen needs a reason.' }] };
  const snapshot = state.entries.filter((x) => x.person === person && x.date >= p.from && x.date <= p.to).map((e) => ({ id: e.id, frozen: e.frozen }));
  p.amendments.push({ at: nowIso(now), by: reviewer.id, reason: reason.trim() });
  p.status = 'open'; p.approvedBy = null; p.approvedAt = null;
  for (const e of state.entries.filter((x) => x.person === person && x.date >= p.from && x.date <= p.to)) delete e.frozen;
  audit(state, reviewer.id, 'reopen', 'period', p.id, { frozen: snapshot }, { reason: reason.trim() }, now);
  return { ok: true, period: p };
}

export { monthOf, fromMinutes };
