import { h, chip } from './dom.js';
import { dayTotals, leaveOn, holidayOn, periodChecks } from '../validate.js';
import { CATEGORIES, WORKED } from '../rules.js';
import { submitPeriod, getPeriod } from '../store.js';
import { eachDay, monthRange, shiftMonth, fmtHours, WEEKDAY_NAMES, weekday, isWeekend } from '../dates.js';

export function timesheetView(ctx) {
  const { state } = ctx;
  const actor = ctx.actor();
  const root = h('div', {});
  if (!actor) return root;
  const ym = ctx.ui.month;
  const { from, to } = monthRange(ym);
  const period = getPeriod(state, actor.id, ym, false);
  const checks = periodChecks(state, actor.id, ym, { today: ctx.today() });

  root.append(h('div', { class: 'row datenav' },
    h('button', { onClick: () => { ctx.ui.month = shiftMonth(ym, -1); ctx.rerender(); } }, '‹'),
    h('strong', { class: 'monthlabel' }, ym),
    h('button', { onClick: () => { ctx.ui.month = shiftMonth(ym, 1); ctx.rerender(); } }, '›'),
    chip(period.status, period.status === 'locked' ? 'info' : period.status === 'submitted' ? 'warn' : '')));

  const rows = eachDay(from, to).map((day) => {
    const t = dayTotals(state, actor.id, day);
    const leave = leaveOn(state, actor.id, day); const hol = holidayOn(state, day);
    const flags = [];
    const working = !isWeekend(day) && !hol && !leave;
    if (leave) flags.push(chip('leave', 'info'));
    if (hol) flags.push(chip(hol.name, 'info'));
    if (isWeekend(day) && t.entries.length) flags.push(chip('weekend', 'warn'));
    if (working && day <= ctx.today() && !t.entries.length) flags.push(chip('missing', 'bad'));
    if (t.total > state.settings.maxDayHours * 60) flags.push(chip('over', 'bad'));
    if (working && t.entries.length && t.total < state.settings.minDayHours * 60 && day < ctx.today()) flags.push(chip('under', 'warn'));
    const worked = Object.entries(t.byCategory).filter(([c]) => WORKED[c]).reduce((a, [, m]) => a + m, 0);
    return h('tr', { class: isWeekend(day) ? 'weekend' : '', onClick: () => { ctx.ui.date = day; ctx.ui.draft = null; ctx.ui.manual = true; ctx.go('time'); } },
      h('td', {}, `${WEEKDAY_NAMES[weekday(day)]} ${day.slice(8)}`), h('td', {}, t.total ? fmtHours(t.total) : ''), h('td', {}, worked ? fmtHours(worked) : ''), h('td', {}, flags));
  });
  root.append(h('div', { class: 'card tablewrap' }, h('table', { class: 'days' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Day'), h('th', {}, 'Tracked'), h('th', {}, 'Worked'), h('th', {}, 'Flags'))), h('tbody', {}, rows))));

  // totals by category
  const totals = {};
  for (const e of state.entries.filter((x) => x.person === actor.id && x.date >= from && x.date <= to)) {
    const d = ctx.derive(e);
    totals[d.tag] = (totals[d.tag] || 0) + ctx.minutes(e);
  }
  root.append(h('div', { class: 'card' }, h('h3', {}, 'This month'),
    Object.keys(totals).length ? h('ul', { class: 'plain' }, Object.entries(totals).map(([k, m]) => h('li', {}, `${k}: ${fmtHours(m)}`))) : h('p', { class: 'muted' }, 'No entries yet.'),
    h('p', { class: 'muted' }, 'Worked hours are R&D plus Non-R&D. Lunch, Off and Interruption are tracked but not counted.')));

  // submit
  const ack = h('input', { type: 'checkbox' });
  const msg = h('p', { class: 'issues err-text' });
  const box = h('div', { class: 'card' }, h('h3', {}, 'Submit for review'));
  if (period.status !== 'open') box.append(h('p', {}, period.status === 'submitted' ? 'Submitted. Waiting for the reviewer.' : 'Locked. Changes need the reviewer to reopen the period.'));
  else {
    if (checks.blockers.length) box.append(h('p', { class: 'strong' }, 'Fix these before submitting:'), h('ul', { class: 'issues' }, checks.blockers.map((b) => h('li', { class: 'err' }, b.msg))));
    if (checks.warnings.length) box.append(h('p', { class: 'strong' }, 'Confirm these days are right:'), h('ul', { class: 'issues' }, checks.warnings.map((b) => h('li', { class: 'warn' }, b.msg))),
      h('label', { class: 'check' }, ack, ' I have checked the flagged days'));
    box.append(msg, h('button', { class: 'primary', disabled: checks.blockers.length > 0, onClick: () => {
      const r = submitPeriod(state, actor.id, ym, actor.id, { today: ctx.today(), ackWarnings: ack.checked });
      if (!r.ok) { msg.textContent = r.issues[0].msg; return; }
      ctx.commit(); ctx.toast('Submitted for review.');
    } }, 'Submit period'));
  }
  root.append(box);
  return root;
}
