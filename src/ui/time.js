import { h, field, chip } from './dom.js';
import { entryForm } from './entryform.js';
import { deriveEntry, CATEGORIES } from '../rules.js';
import { entryMinutes, dayTotals, leaveOn, holidayOn } from '../validate.js';
import { startTimer, stopTimer, discardTimer, timerElapsedMinutes, deleteEntry, saveEntry, lunchDraft } from '../store.js';
import { addDays, fmtHours, todayLocal, timeLocal, WEEKDAY_NAMES, weekday } from '../dates.js';

let tick = null;

export function timeView(ctx) {
  if (tick) { clearInterval(tick); tick = null; }
  const { state } = ctx;
  const actor = ctx.actor();
  const root = h('div', {});
  if (!actor) return root;
  const date = ctx.ui.date;

  // ---- timer ----
  const timerCard = h('section', { class: 'card timer' });
  if (state.timer && state.timer.person === actor.id) {
    const t = state.timer;
    const pr = state.projects.find((p) => p.id === t.projectId);
    const elapsed = h('span', { class: 'big' });
    const warn = h('p', { class: 'issues err-text' });
    const upd = () => {
      const m = timerElapsedMinutes(state, new Date());
      elapsed.textContent = fmtHours(m) + (m < 60 ? '' : '');
      warn.textContent = m / 60 > state.settings.timerLimitHours ? `Timer has run over ${state.settings.timerLimitHours}h. Check the end time when you stop.` : '';
    };
    upd(); tick = setInterval(upd, 15000);
    timerCard.append(h('h3', {}, 'Timer running'), h('p', {}, h('strong', {}, pr ? pr.name : ''), t.itemKey ? ` / ${t.itemKey}` : '', t.description ? ` - ${t.description}` : ''),
      h('p', {}, elapsed, ' since ', timeLocal(new Date(t.startedAt))), warn,
      h('div', { class: 'row actions' },
        h('button', { class: 'primary', onClick: () => {
          const r = stopTimer(state, new Date(), { localDate: todayLocal, localTime: timeLocal });
          ctx.ui.date = r.draft.date; ctx.ui.draft = r.draft; ctx.ui.draftNote = r.overran ? 'The timer ran long or past midnight. Fix the end time before saving.' : 'Check the times, then save.';
          ctx.commit();
        } }, 'Stop and review'),
        h('button', { onClick: () => { if (confirm('Discard this timer without saving?')) { discardTimer(state, actor.id); ctx.commit(); } } }, 'Discard')));
  } else if (state.timer) {
    timerCard.append(h('h3', {}, 'Timer'), h('p', { class: 'muted' }, 'Another person has a timer running on this device.'));
  } else {
    const project = h('select', {}, h('option', { value: '' }, 'Choose project'), state.projects.filter((p) => !p.archived).map((p) => h('option', { value: p.id }, `${p.name} (${CATEGORIES[p.category]})`)));
    const item = h('select', {});
    const itemF = field('Work item', item); itemF.hidden = true;
    const desc = h('input', { type: 'text', placeholder: 'What are you starting?' });
    const msg = h('p', { class: 'issues err-text' });
    project.addEventListener('change', () => {
      const pr = state.projects.find((p) => p.id === project.value);
      itemF.hidden = !(pr && pr.category === 'rd');
      item.replaceChildren(h('option', { value: '' }, 'Choose work item'), ...state.items.filter((i) => i.projectId === project.value && i.qualification.status !== 'does_not_qualify').map((i) => h('option', { value: i.key }, `${i.key}: ${i.title}`)));
    });
    timerCard.append(h('h3', {}, 'Timer'), field('Project', project), itemF, field('Description', desc), msg,
      h('button', { class: 'primary', onClick: () => {
        const pr = state.projects.find((p) => p.id === project.value);
        if (pr && pr.category === 'rd' && !item.value) { msg.textContent = 'Choose a work item. R&D-eligible projects need one.'; return; }
        if (pr && pr.category !== 'lunch' && pr.category !== 'off' && !desc.value.trim()) { msg.textContent = 'Add a short description.'; return; }
        const r = startTimer(state, { person: actor.id, projectId: project.value, itemKey: item.value, description: desc.value.trim() }, new Date());
        if (!r.ok) { msg.textContent = r.issues[0].msg; return; }
        ctx.commit();
      } }, 'Start timer'));
  }

  // ---- date nav + form ----
  const dateInput = h('input', { type: 'date', value: date, onChange: (ev) => { if (ev.target.value) { ctx.ui.date = ev.target.value; ctx.ui.draft = null; ctx.ui.editing = null; ctx.rerender(); } } });
  const nav = h('div', { class: 'row datenav' },
    h('button', { onClick: () => { ctx.ui.date = addDays(date, -1); ctx.ui.draft = null; ctx.rerender(); } }, '‹'),
    dateInput,
    h('button', { onClick: () => { ctx.ui.date = addDays(date, 1); ctx.ui.draft = null; ctx.rerender(); } }, '›'),
    h('button', { onClick: () => { ctx.ui.date = ctx.today(); ctx.ui.draft = null; ctx.rerender(); } }, 'Today'));

  let form;
  const editing = ctx.ui.editing && state.entries.find((e) => e.id === ctx.ui.editing);
  if (editing) form = entryForm(ctx, { ...editing }, { onSaved: () => { ctx.ui.editing = null; ctx.rerender(); }, onCancel: () => { ctx.ui.editing = null; ctx.rerender(); } });
  else {
    const draft = ctx.ui.draft || { person: actor.id, date, start: '', end: '', projectId: '', itemKey: '', description: '', source: 'manual' };
    form = entryForm(ctx, draft, { onSaved: () => { ctx.ui.draft = null; ctx.ui.draftNote = ''; ctx.commit(); }, onCancel: ctx.ui.draft ? () => { ctx.ui.draft = null; ctx.ui.draftNote = ''; ctx.commit(); } : null });
    if (ctx.ui.draftNote) form.prepend(h('p', { class: 'banner' }, ctx.ui.draftNote));
  }

  // ---- day list ----
  const t = dayTotals(state, actor.id, date);
  const worked = Object.entries(t.byCategory).filter(([c]) => c === 'rd' || c === 'nonrd').reduce((a, [, m]) => a + m, 0);
  const leave = leaveOn(state, actor.id, date); const hol = holidayOn(state, date);
  const list = h('section', { class: 'card' },
    h('h3', {}, `${WEEKDAY_NAMES[weekday(date)]} ${date}`),
    h('p', { class: 'muted' }, `Tracked ${fmtHours(t.total)}, worked ${fmtHours(worked)} (R&D plus Non-R&D). `, leave ? chip(`On leave: ${leave.type}`, 'info') : null, hol ? chip(hol.name, 'info') : null),
    t.entries.length ? h('ul', { class: 'entries' }, t.entries.slice().sort((a, b) => (a.start || 'zz').localeCompare(b.start || 'zz')).map((e) => entryRow(ctx, e))) : h('p', { class: 'muted' }, 'Nothing logged for this day.'),
    h('div', { class: 'row actions' }, h('button', { onClick: () => {
      const r = saveEntry(state, lunchDraft(actor.id, date), actor.id, { today: ctx.today() });
      if (!r.ok) ctx.toast(r.issues.find((i) => i.level === 'error').msg, true); else { ctx.commit(); ctx.toast('Lunch added.'); }
    } }, 'Add lunch (12:30-13:30)')));

  root.append(timerCard, nav, form, list);
  return root;
}

function entryRow(ctx, e) {
  const d = deriveEntry(ctx.state, e);
  const per = ctx.state.periods.find((p) => p.person === e.person && e.date >= p.from && e.date <= p.to);
  const locked = per && per.status !== 'open';
  return h('li', { class: `entry cat-${d.category}` },
    h('div', { class: 'main' },
      h('strong', {}, `${e.start && e.end ? `${e.start}-${e.end}` : 'All day'}  ${fmtHours(entryMinutes(e))}`),
      h('div', {}, `${d.project ? d.project.name : '?'}${e.itemKey ? ` / ${e.itemKey}` : ''}`),
      e.description ? h('div', { class: 'muted' }, e.description) : null,
      e.override ? h('div', { class: 'muted' }, `Reason: ${e.override}`) : null),
    h('div', { class: 'side' }, chip(d.tag, d.pending ? 'warn' : d.category), d.billable ? chip('billable') : null, locked ? chip(per.status, 'info') : null,
      !locked && !e.leaveId ? h('button', { class: 'small', onClick: () => { ctx.ui.editing = e.id; ctx.rerender(); } }, 'Edit') : null,
      !locked && !e.leaveId ? h('button', { class: 'small danger', onClick: () => { if (confirm('Delete this entry? The original stays in the audit trail.')) { const r = deleteEntry(ctx.state, e.id, ctx.actorId()); if (r.ok) { ctx.commit(); } } } }, 'Delete') : null));
}
