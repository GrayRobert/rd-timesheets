import { isValidDate, isTime, toMinutes, isWeekend, addDays, daysBetween, eachDay, monthRange, fmtHours } from './dates.js';
import { STATUS, deriveEntry } from './rules.js';

// Each issue: { level: 'error' | 'warn', code, msg }. Errors block saving. Warnings are shown live.

const KEY_ONLY = /^\s*[A-Za-z][A-Za-z0-9]*-\d+\s*$/;
const err = (code, msg) => ({ level: 'error', code, msg });
const warn = (code, msg) => ({ level: 'warn', code, msg });

export function entryMinutes(e) {
  if (e.start && e.end && isTime(e.start) && isTime(e.end)) return toMinutes(e.end) - toMinutes(e.start);
  return Number(e.minutes) || 0;
}

export function leaveOn(state, person, date) {
  return state.leave.find((l) => l.person === person && l.date === date) || null;
}
export function holidayOn(state, date) {
  return state.holidays.find((h) => h.date === date) || null;
}

function periodStatusFor(state, person, date) {
  const p = state.periods.find((x) => x.person === person && date >= x.from && date <= x.to);
  return p ? p.status : 'open';
}

export function dayEntries(state, person, date, exceptId) {
  return state.entries.filter((e) => e.person === person && e.date === date && e.id !== exceptId);
}

export function overlaps(a, b) {
  if (!(a.start && a.end && b.start && b.end)) return false;
  return toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
}

export function validateEntry(state, e, { today, exceptId } = {}) {
  const out = [];
  if (!e.person || !state.people.some((p) => p.id === e.person)) out.push(err('person', 'Pick a person.'));
  if (!isValidDate(e.date)) { out.push(err('date', 'Enter a valid date.')); return out; }
  if (today && e.date > today) out.push(err('future', 'Entries cannot be in the future.'));

  const timed = !!(e.start || e.end);
  if (timed) {
    if (!isTime(e.start) || !isTime(e.end)) out.push(err('time', 'Enter start and end times (HH:MM).'));
    else if (toMinutes(e.end) <= toMinutes(e.start)) out.push(err('midnight', 'End must be after start on the same day. Split entries that cross midnight.'));
  } else if (!(Number(e.minutes) > 0)) out.push(err('time', 'Enter start and end times.'));
  const mins = entryMinutes(e);
  if (mins > 0 && mins < 1) out.push(err('short', 'Entry is too short.'));
  if (mins > 24 * 60) out.push(err('over24', 'An entry cannot be longer than 24 hours.'));

  const project = state.projects.find((p) => p.id === e.projectId);
  if (!project) { out.push(err('project', 'Pick a project. The project decides the category and billable flag.')); return out; }
  if (project.archived) out.push(err('archived', 'This project is archived. Pick another.'));
  const d = deriveEntry(state, e);

  const needsDesc = d.category === 'rd' || d.category === 'nonrd' || d.category === 'interruption';
  const desc = (e.description || '').trim();
  if (needsDesc && !desc) out.push(err('desc', 'Describe what you did.'));
  else if (needsDesc && KEY_ONLY.test(desc)) out.push(err('desc_key', 'The description cannot be only a ticket key. Say what you did.'));

  if (d.category === 'rd') {
    const item = e.itemKey ? state.items.find((i) => i.key === e.itemKey) : null;
    if (!e.itemKey) out.push(err('item_required', 'R&D-eligible projects need a work item. Qualification lives on the work item.'));
    else if (!item) out.push(err('item_unknown', `Work item ${e.itemKey} does not exist.`));
    else if (item.projectId !== project.id) out.push(err('item_project', 'That work item belongs to a different project.'));
    else if (item.qualification.status === STATUS.DOES_NOT_QUALIFY) out.push(err('item_excluded', 'This work item was decided as not R&D. Log it to a Non-R&D project instead.'));
    else if (item.qualification.status === STATUS.NEEDS_REVIEW) {
      if (!e.parkPending) out.push(err('item_pending', 'This work item has not passed the qualification test. Get it reviewed, or park the entry as pending.'));
      else out.push(warn('pending', 'Parked as pending. A pending entry blocks locking the period.'));
    }
  } else if (e.itemKey) {
    const item = state.items.find((i) => i.key === e.itemKey);
    if (!item) out.push(err('item_unknown', `Work item ${e.itemKey} does not exist.`));
  }

  if (isValidDate(e.date) && e.person) {
    // Overrides: a reason is needed for unusual days.
    const override = (e.override || '').trim();
    const reasons = [];
    if (d.category !== 'off') {
      if (isWeekend(e.date)) reasons.push('weekend');
      if (leaveOn(state, e.person, e.date)) reasons.push('a leave day');
      const hol = holidayOn(state, e.date);
      if (hol) reasons.push(`a public holiday (${hol.name})`);
    }
    if (today && daysBetween(e.date, today) > state.settings.backdateDays) reasons.push(`older than ${state.settings.backdateDays} days`);
    if (reasons.length) {
      if (!override) out.push(err('override', `This entry is on ${reasons.join(' and ')}. Add a reason.`));
      else out.push(warn('override', `On ${reasons.join(' and ')}: reason recorded.`));
    }

    if (periodStatusFor(state, e.person, e.date) !== 'open') out.push(err('locked', 'This period is submitted or locked. Ask your team leader or an admin to return or reopen it.'));

    const others = dayEntries(state, e.person, e.date, exceptId);
    const clash = others.find((o) => overlaps(e, o));
    if (clash) out.push(err('overlap', `Overlaps another entry (${clash.start}-${clash.end}).`));
    const dup = others.find((o) => o.projectId === e.projectId && (o.itemKey || '') === (e.itemKey || '') && (o.description || '').trim().toLowerCase() === desc.toLowerCase() && entryMinutes(o) === mins);
    if (dup) out.push(err('duplicate', 'An identical entry already exists for this day.'));
    if (d.category === 'lunch' && others.some((o) => deriveEntry(state, o).category === 'lunch')) out.push(err('double_lunch', 'Lunch is already recorded for this day.'));

    const total = others.reduce((a, o) => a + entryMinutes(o), 0) + Math.max(mins, 0);
    if (total > 24 * 60) out.push(err('day24', 'That makes more than 24 hours in one day.'));
    else if (total > state.settings.maxDayHours * 60) out.push(warn('day_over', `The day would total ${fmtHours(total)}, above ${state.settings.maxDayHours}h. Check for a timer left running.`));
  }
  return out;
}

export const hasErrors = (issues) => issues.some((i) => i.level === 'error');

// Day totals for one person.
export function dayTotals(state, person, date) {
  const entries = dayEntries(state, person, date);
  const byCategory = {};
  let total = 0;
  for (const e of entries) {
    const d = deriveEntry(state, e);
    const m = entryMinutes(e);
    total += m;
    byCategory[d.category] = (byCategory[d.category] || 0) + m;
  }
  return { entries, total, byCategory };
}

// Period-level checks used before submit and lock. Blockers stop submit. Warnings must be acknowledged.
// First day we can fairly expect entries from this person: earliest of their first entry
// and the day they were added. Days before this are never flagged as missing.
export function trackingStart(state, person) {
  const dates = state.entries.filter((e) => e.person === person).map((e) => e.date);
  const created = (state.audit || []).find((a) => a.kind === 'person' && a.action === 'create' && a.refId === person);
  if (created && created.ts) {
    const d = new Date(created.ts);
    if (!isNaN(d)) dates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return dates.length ? dates.sort()[0] : null;
}

export function periodChecks(state, person, ym, { today } = {}) {
  const { from, to } = monthRange(ym);
  const blockers = [];
  const warnings = [];
  const entries = state.entries.filter((e) => e.person === person && e.date >= from && e.date <= to);
  if (!entries.length) blockers.push({ code: 'empty', msg: 'No entries in this period.' });

  const pending = entries.filter((e) => deriveEntry(state, e).pending);
  if (pending.length) blockers.push({ code: 'pending', msg: `${pending.length} pending ${pending.length === 1 ? 'entry' : 'entries'} on work items that have not passed qualification.` });

  const last = today && today < to ? addDays(today, -1) : to;
  const missing = [];
  const startDay = trackingStart(state, person);
  for (const day of eachDay(from, to)) {
    const t = dayTotals(state, person, day);
    const hasEntries = t.entries.length > 0;
    for (let i = 0; i < t.entries.length; i++) for (let j = i + 1; j < t.entries.length; j++) {
      if (overlaps(t.entries[i], t.entries[j])) blockers.push({ code: 'overlap', date: day, msg: `${day}: overlapping entries.` });
    }
    if (hasEntries && t.total > 24 * 60) blockers.push({ code: 'day24', date: day, msg: `${day}: more than 24 hours.` });
    if (hasEntries && t.total > state.settings.maxDayHours * 60) warnings.push({ code: 'day_over', date: day, msg: `${day}: ${fmtHours(t.total)} is above ${state.settings.maxDayHours}h.` });
    const working = !isWeekend(day) && !holidayOn(state, day) && !leaveOn(state, person, day);
    if (day <= last && working && startDay && day >= startDay) {
      if (!hasEntries) missing.push(day);
      else if (t.total < state.settings.minDayHours * 60) warnings.push({ code: 'day_under', date: day, msg: `${day}: only ${fmtHours(t.total)} (lunch and interruptions counted).` });
    }
    if (hasEntries && isWeekend(day)) warnings.push({ code: 'weekend', date: day, msg: `${day}: weekend entries.` });
    if (hasEntries && !working && !isWeekend(day)) {
      const nonOff = t.entries.filter((e) => deriveEntry(state, e).category !== 'off');
      if (nonOff.length) warnings.push({ code: 'off_day', date: day, msg: `${day}: work logged on a leave day or holiday.` });
    }
  }
  if (missing.length) {
    const shown = missing.slice(0, 6).map((d) => d.slice(5)).join(', ');
    blockers.push({ code: 'missing', dates: missing, msg: `${missing.length} working ${missing.length === 1 ? 'day has' : 'days have'} no entries and no leave: ${shown}${missing.length > 6 ? ', ...' : ''}.` });
  }
  return { blockers, warnings, entryCount: entries.length };
}

// Validate qualification input for a work item.
export function validateQualification({ status, reason, answers }) {
  const out = [];
  if (!Object.values(STATUS).includes(status)) out.push(err('status', 'Pick an outcome.'));
  if (status !== STATUS.NEEDS_REVIEW && !(reason || '').trim()) out.push(err('reason', 'A decision needs a written reason.'));
  if (status === STATUS.QUALIFIES) {
    const missing = ['novel', 'creative', 'uncertain', 'systematic', 'transferable'].filter((k) => !(answers?.[k] || '').trim());
    if (missing.length) out.push(err('answers', `Answer every criterion to mark qualifies. Missing: ${missing.join(', ')}.`));
  }
  return out;
}
