import { h, chip } from './dom.js';
import { dayTotals, leaveOn, holidayOn, periodChecks, trackingStart } from '../validate.js';
import { CATEGORIES, WORKED } from '../rules.js';
import { submitPeriod, getPeriod } from '../store.js';
import { eachDay, monthRange, shiftMonth, addDays, fmtHours, WEEKDAY_NAMES, weekday, isWeekend, monthOf } from '../dates.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d) => `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`;
const mondayOf = (d) => addDays(d, -((weekday(d) + 6) % 7));

export function timesheetView(ctx) {
  const { state } = ctx;
  const actor = ctx.subject();
  const mine = ctx.actor() && actor && ctx.actor().id === actor.id;
  const root = h('div', {});
  if (!actor) return root;
  const today = ctx.today();
  if (!ctx.ui.week) ctx.ui.week = mondayOf(today);
  const ws = ctx.ui.week; const we = addDays(ws, 6);
  const setWeek = (w) => { ctx.ui.week = w; ctx.ui.month = monthOf(w); ctx.rerender(); };
  const ym = monthOf(ws);
  const { from, to } = monthRange(ym);
  const period = getPeriod(state, actor.id, ym, false);
  const checks = periodChecks(state, actor.id, ym, { today });
  const startDay = trackingStart(state, actor.id);
  const dayMin = state.settings.minDayHours * 60;

  // week header
  const label = ws === mondayOf(today) ? 'This week' : we === addDays(mondayOf(today), -1) ? 'Last week' : 'Week';
  root.append(h('div', { class: 'weeknav' },
    h('button', { 'aria-label': 'Previous week', onClick: () => setWeek(addDays(ws, -7)) }, '\u2039'),
    h('div', { class: 'wl' }, h('strong', {}, `${short(ws)} - ${short(we)}`), h('span', { class: 'muted' }, label)),
    h('button', { 'aria-label': 'Next week', onClick: () => setWeek(addDays(ws, 7)) }, '\u203a')));
  if (ws !== mondayOf(today)) root.append(h('div', { class: 'tothis' }, h('button', { class: 'link', onClick: () => setWeek(mondayOf(today)) }, 'Back to this week')));

  const week = eachDay(ws, we).map((day) => {
    const t = dayTotals(state, actor.id, day);
    const leave = leaveOn(state, actor.id, day); const hol = holidayOn(state, day);
    const working = !isWeekend(day) && !hol && !leave;
    const worked = Object.entries(t.byCategory).filter(([c]) => WORKED[c]).reduce((x, [, m]) => x + m, 0);
    return { day, t, leave, hol, working, worked };
  });
  const tracked = week.reduce((x, d) => x + d.t.total, 0);
  const expected = week.filter((d) => d.working && (!startDay || d.day >= startDay)).length * dayMin;
  const pct = expected ? Math.min(100, Math.round((tracked / expected) * 100)) : 0;
  root.append(h('div', { class: 'card wsum' },
    h('div', { class: 'wtot' }, h('span', { class: 'big' }, fmtHours(tracked) || '0h'), expected ? h('span', { class: 'muted' }, ` of ${fmtHours(expected)} expected`) : h('span', { class: 'muted' }, ' tracked')),
    expected ? h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })) : null,
    h('span', { class: `chip ${period.status === 'locked' ? 'info' : period.status === 'submitted' ? 'warn' : ''}` }, `${ym} ${period.status}`)));

  // days, with time grouped by project
  for (const { day, t, leave, hol, working, worked } of week) {
    const flags = [];
    if (leave) flags.push(chip('leave', 'info'));
    if (hol) flags.push(chip(hol.name, 'info'));
    if (isWeekend(day) && t.entries.length) flags.push(chip('weekend', 'warn'));
    if (working && day < today && startDay && day >= startDay && !t.entries.length) flags.push(chip('no time logged', 'bad'));
    if (t.total > state.settings.maxDayHours * 60) flags.push(chip('over', 'bad'));
    if (working && t.entries.length && t.total < dayMin && day < today) flags.push(chip('under', 'warn'));
    const byProject = new Map();
    for (const e of t.entries) {
      const d = ctx.derive(e);
      const name = d.project ? d.project.name : (d.tag || 'Other');
      byProject.set(name, (byProject.get(name) || 0) + ctx.minutes(e));
    }
    const muted = !t.entries.length && !flags.length;
    root.append(h('section', { class: `wday${day === today ? ' today' : ''}${isWeekend(day) ? ' weekend' : ''}${muted ? ' quiet' : ''}` },
      h('button', { class: 'wdhead', onClick: () => { ctx.ui.date = day; ctx.ui.draft = null; ctx.ui.manual = true; ctx.go('time'); } },
        h('div', { class: 'wdname' }, h('strong', {}, `${WEEKDAY_NAMES[weekday(day)]} ${+day.slice(8)}`), day === today ? h('span', { class: 'chip' }, 'today') : null, flags),
        h('div', { class: 'wdtot' }, t.total ? h('strong', {}, fmtHours(t.total)) : h('span', { class: 'muted' }, '-'), h('span', { class: 'plus', 'aria-hidden': 'true' }, '+'))),
      byProject.size ? h('ul', { class: 'wproj' }, [...byProject].map(([n, m]) => h('li', {}, h('span', { class: 'dotp' }), h('span', { class: 'pn' }, n), h('span', { class: 'pm' }, fmtHours(m))))) : null));
  }

  // totals by category for the week
  const totals = {};
  for (const e of state.entries.filter((x) => x.person === actor.id && x.date >= ws && x.date <= we)) {
    const d = ctx.derive(e);
    totals[d.tag] = (totals[d.tag] || 0) + ctx.minutes(e);
  }
  root.append(h('div', { class: 'card' }, h('h3', {}, 'Week by category'),
    Object.keys(totals).length ? h('ul', { class: 'plain' }, Object.entries(totals).map(([k, m]) => h('li', {}, `${k}: ${fmtHours(m)}`))) : h('p', { class: 'muted' }, 'No entries this week.'),
    h('p', { class: 'muted' }, 'Worked hours are R&D plus Non-R&D. Lunch, Off and Interruption are tracked but not counted.')));

  // submit
  const ack = h('input', { type: 'checkbox' });
  if (!mine) { root.append(h('section', { class: 'card' }, h('p', { class: 'muted' }, `${actor.name} submits their own period. Approve or return it on the Review tab.`))); return root; }
  const msg = h('p', { class: 'issues err-text' });
  const box = h('div', { class: 'card' }, h('h3', {}, `Submit ${ym} for review`));
  if (period.status !== 'open') box.append(h('p', {}, period.status === 'submitted' ? 'Submitted. Waiting for your team leader or an admin.' : 'Locked. Changes need your team leader or an admin to reopen the period.'));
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
