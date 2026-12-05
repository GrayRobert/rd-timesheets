import { h, chip } from './dom.js';
import { entryForm } from './entryform.js';
import { deriveEntry, CATEGORIES } from '../rules.js';
import { entryMinutes, dayTotals, leaveOn, holidayOn } from '../validate.js';
import { startTimer, stopTimer, discardTimer, deleteEntry, saveEntry, lunchDraft } from '../store.js';
import { addDays, fmtHours, todayLocal, timeLocal, fromMinutes, WEEKDAY_NAMES, weekday } from '../dates.js';

let tick = null;
const pad = (n) => String(n).padStart(2, '0');
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`; };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// A freshly opened manual sheet should be valid, not blank: default to the last half hour,
// pinned inside the current day so end is always after start.
function defaultTimes(now = new Date()) {
  const mins = now.getHours() * 60 + now.getMinutes();
  const end = Math.min(Math.max(mins, 30), 1439);
  return { start: fromMinutes(end - 30), end: fromMinutes(end) };
}
function dayLabel(date, today) {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  return `${WEEKDAY_NAMES[weekday(date)]}, ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
}

export function timeView(ctx) {
  if (tick) { clearInterval(tick); tick = null; }
  const { state } = ctx;
  const actor = ctx.subject();
  const me = ctx.actor();
  const mine = !!(me && actor && me.id === actor.id);
  const by = ctx.actorId();
  const root = h('div', { class: 'tracker' });
  if (!actor) return root;
  const today = ctx.today();
  const running = state.timer && state.timer.person === actor.id ? state.timer : null;

  // ---- timer bar ----
  const bar = h('section', { class: `timerbar${running ? ' on' : ''}` });
  if (!mine) {
    bar.append(h('p', { class: 'muted' }, `The timer is for your own time. You can still add or fix time for ${actor.name}.`), h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => { ctx.ui.manual = true; ctx.rerender(); } }, `+ Add time for ${actor.name}`)));
  } else if (running) {
    const pr = state.projects.find((p) => p.id === running.projectId);
    const clockEl = h('div', { class: 'clock', 'aria-label': 'Elapsed time' });
    const warn = h('p', { class: 'err-text' });
    const upd = () => {
      const ms = Date.now() - new Date(running.startedAt).getTime();
      clockEl.textContent = clock(ms);
      warn.textContent = ms / 3600000 > state.settings.timerLimitHours ? `Running over ${state.settings.timerLimitHours}h. Check the end time when you stop.` : '';
    };
    upd(); tick = setInterval(upd, 1000);
    bar.append(
      h('div', { class: 'what' }, h('div', { class: 'desc' }, running.description || '(no description)'),
        h('div', { class: 'sub2' }, h('span', { class: 'dotp' }), pr ? pr.name : '', running.itemKey ? ` / ${running.itemKey}` : '', ` · started ${timeLocal(new Date(running.startedAt))}`)),
      clockEl,
      h('div', { class: 'ctl' },
        h('button', { class: 'stop', onClick: () => {
          const r = stopTimer(state, new Date(), { localDate: todayLocal, localTime: timeLocal });
          ctx.ui.date = r.draft.date; ctx.ui.draft = r.draft; ctx.ui.draftNote = r.overran ? 'The timer ran long or past midnight. Fix the end time before saving.' : 'Check the times, then save.';
          ctx.commit();
        } }, 'STOP'),
        h('button', { class: 'ghost', title: 'Discard timer', 'aria-label': 'Discard timer', onClick: () => { if (confirm('Discard this timer without saving?')) { discardTimer(state, actor.id); ctx.commit(); } } }, 'Discard')),
      warn);
  } else if (state.timer) {
    bar.append(h('p', { class: 'muted' }, 'Another person has a timer running on this device.'));
  } else {
    const draft = ctx.ui.quick || (ctx.ui.quick = { desc: '', projectId: '', itemKey: '' });
    const desc = h('input', { type: 'text', class: 'q-desc', value: draft.desc, placeholder: 'What are you working on?', autocomplete: 'off', 'aria-label': 'Description' });
    const project = h('select', { class: 'q-proj', 'aria-label': 'Project' }, h('option', { value: '' }, 'Project'),
      state.projects.filter((p) => !p.archived).map((p) => h('option', { value: p.id, selected: p.id === draft.projectId }, `${p.name} (${CATEGORIES[p.category]})`)));
    const item = h('select', { class: 'q-item', 'aria-label': 'Work item' });
    const msg = h('p', { class: 'err-text' });
    const idle = h('div', { class: 'clock idle' }, '00:00:00');
    const fillItems = () => {
      const pr = state.projects.find((p) => p.id === project.value);
      item.hidden = !(pr && pr.category === 'rd');
      item.replaceChildren(h('option', { value: '' }, 'Work item'), ...state.items.filter((i) => i.projectId === project.value && i.qualification.status !== 'does_not_qualify').map((i) => h('option', { value: i.key, selected: i.key === draft.itemKey }, `${i.key}: ${i.title}`)));
    };
    fillItems();
    desc.addEventListener('input', () => { draft.desc = desc.value; });
    item.addEventListener('change', () => { draft.itemKey = item.value; });
    project.addEventListener('change', () => { draft.projectId = project.value; draft.itemKey = ''; fillItems(); msg.textContent = ''; });
    const start = () => {
      const pr = state.projects.find((p) => p.id === project.value);
      if (!pr) { msg.textContent = 'Choose a project to start.'; return; }
      if (pr.category === 'rd' && !item.value) { msg.textContent = 'Choose a work item. R&D projects need one.'; return; }
      if (pr.category !== 'lunch' && pr.category !== 'off' && !desc.value.trim()) { msg.textContent = 'Add a short description.'; desc.focus(); return; }
      const r = startTimer(state, { person: actor.id, projectId: project.value, itemKey: item.value, description: desc.value.trim() }, new Date());
      if (!r.ok) { msg.textContent = r.issues[0].msg; return; }
      ctx.ui.quick = null; ctx.commit();
    };
    desc.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') start(); });
    bar.append(desc, h('div', { class: 'pick' }, project, item), idle,
      h('div', { class: 'ctl' }, h('button', { class: 'start', onClick: start }, 'START'),
        h('button', { class: 'manual', onClick: () => { ctx.ui.manual = true; ctx.rerender(); } }, '+ Add time manually')), msg);
  }
  root.append(bar);

  // ---- form sheet: stopped timer, edit, or manual ----
  const editing = ctx.ui.editing && state.entries.find((e) => e.id === ctx.ui.editing);
  const close = () => { ctx.ui.draft = null; ctx.ui.editing = null; ctx.ui.manual = false; ctx.ui.draftNote = ''; ctx.commit(); };
  if (editing || ctx.ui.draft || ctx.ui.manual) {
    let form;
    if (editing) form = entryForm(ctx, { ...editing }, { onSaved: close, onCancel: close, onDelete: () => { if (confirm('Delete this entry? The original stays in the audit trail.')) { const r = deleteEntry(state, editing.id, ctx.actorId()); if (r.ok) { ctx.toast('Entry deleted.'); close(); } else ctx.toast(r.issues[0].msg, true); } } });
    else {
      const draft = ctx.ui.draft || { person: actor.id, date: ctx.ui.date || today, ...defaultTimes(), projectId: '', itemKey: '', description: '', source: 'manual' };
      form = entryForm(ctx, draft, { onSaved: close, onCancel: close, title: ctx.ui.draft ? 'Review and save' : 'Add time manually' });
      if (ctx.ui.draftNote) form.querySelector('h3').after(h('p', { class: 'banner' }, ctx.ui.draftNote));
    }
    root.append(h('div', { class: 'sheet-wrap', onClick: (ev) => { if (ev.target === ev.currentTarget && !ctx.ui.draft) close(); } }, h('div', { class: 'sheet' }, form)));
  }

  // ---- entries grouped by day ----
  const days = new Set([today]);
  for (const e of state.entries) if (e.person === actor.id && e.date >= addDays(today, -30) && e.date <= today) days.add(e.date);
  if (ctx.ui.date && ctx.ui.date <= today) days.add(ctx.ui.date);
  const sorted = [...days].sort().reverse();
  const weekStart = addDays(today, -((weekday(today) + 6) % 7));
  let weekMin = 0;
  for (let i = 0; i < 7; i++) weekMin += dayTotals(state, actor.id, addDays(weekStart, i)).total;
  root.append(h('div', { class: 'weekbar' }, h('span', {}, 'This week'), h('strong', {}, fmtHours(weekMin) || '0h')));

  for (const date of sorted) {
    const t = dayTotals(state, actor.id, date);
    const leave = leaveOn(state, actor.id, date); const hol = holidayOn(state, date);
    const list = h('section', { class: 'day' },
      h('header', { class: 'dayhead' }, h('div', {}, h('strong', {}, dayLabel(date, today)), leave ? chip(`Leave: ${leave.type}`, 'info') : null, hol ? chip(hol.name, 'info') : null),
        h('div', { class: 'total' }, h('span', { class: 'muted' }, 'Total '), h('strong', {}, t.total ? fmtHours(t.total) : '0h'))),
      t.entries.length ? h('ul', { class: 'entries' }, t.entries.slice().sort((a, b) => (b.start || '').localeCompare(a.start || '')).map((e) => entryRow(ctx, e, actor)))
        : h('p', { class: 'empty' }, date === today ? 'Nothing tracked yet today. Type what you are working on above and press START.' : 'Nothing logged.'),
      date === today ? h('div', { class: 'dayfoot' }, h('button', { class: 'link', onClick: () => {
        const r = saveEntry(state, lunchDraft(actor.id, date), by, { today });
        if (!r.ok) ctx.toast(r.issues.find((i) => i.level === 'error').msg, true); else { ctx.commit(); ctx.toast('Lunch added.'); }
      } }, '+ Add lunch (12:30-13:30)')) : null);
    root.append(list);
  }
  return root;
}

function entryRow(ctx, e, actor) {
  const d = deriveEntry(ctx.state, e);
  const per = ctx.state.periods.find((p) => p.person === e.person && e.date >= p.from && e.date <= p.to);
  const locked = per && per.status !== 'open';
  const canResume = ctx.actor() && ctx.actor().id === e.person && !ctx.state.timer && !locked && !e.leaveId && d.project && !['lunch', 'off'].includes(d.category);
  const menu = h('details', { class: 'kebab' }, h('summary', { 'aria-label': 'More actions' }, '⋮'),
    h('div', { class: 'menu' },
      !locked && !e.leaveId ? h('button', { onClick: () => { ctx.ui.editing = e.id; ctx.rerender(); } }, 'Edit') : null,
      !locked && !e.leaveId ? h('button', { class: 'danger', onClick: () => { if (confirm('Delete this entry? The original stays in the audit trail.')) { const r = deleteEntry(ctx.state, e.id, ctx.actorId()); if (r.ok) ctx.commit(); } } }, 'Delete') : null,
      locked ? h('span', { class: 'muted pad' }, `Period ${per.status}`) : null));
  return h('li', { class: `entry cat-${d.category}` },
    h('div', { class: `main${!locked && !e.leaveId ? ' tap' : ''}`, onClick: !locked && !e.leaveId ? () => { ctx.ui.editing = e.id; ctx.rerender(); } : null },
      h('div', { class: 'ed' }, e.description || (d.project ? d.project.name : '(no description)')),
      h('div', { class: 'ep' }, h('span', { class: 'dotp' }), `${d.project ? d.project.name : '?'}${e.itemKey ? ` / ${e.itemKey}` : ''}`, ' ', chip(d.tag, d.pending ? 'warn' : d.category), d.billable ? chip('billable') : null, locked ? chip(per.status, 'info') : null),
      e.override ? h('div', { class: 'muted' }, `Reason: ${e.override}`) : null),
    h('div', { class: 'side' },
      h('div', { class: 'span' }, h('div', { class: 'dur' }, fmtHours(entryMinutes(e)) || '0h'), h('div', { class: 'muted' }, e.start && e.end ? `${e.start} - ${e.end}` : 'All day')),
      canResume ? h('button', { class: 'play', title: 'Start a timer with these details', 'aria-label': 'Start timer from this entry', onClick: () => {
        const r = startTimer(ctx.state, { person: actor.id, projectId: e.projectId, itemKey: e.itemKey, description: e.description }, new Date());
        if (!r.ok) ctx.toast(r.issues[0].msg, true); else ctx.commit();
      } }, '▶') : null,
      menu));
      }
