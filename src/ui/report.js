import { h, chip, download } from './dom.js';
import { buildReport, reportTable } from '../report.js';
import { csvCell } from './data.js';
import { session } from '../auth.js';
import { syncNow } from './google.js';
import { scopedState } from '../store.js';

export function reportView(ctx) {
  const real = ctx.realActor() || ctx.actor();
  const state = ctx.signedInAs && real ? scopedState(ctx.state, real) : ctx.state;
  const years = [...new Set([...state.entries.map((e) => e.date.slice(0, 4)), ctx.today().slice(0, 4)])].sort().reverse();
  if (!ctx.ui.year || !years.includes(ctx.ui.year)) ctx.ui.year = years[0];
  const r = buildReport(state, ctx.ui.year);
  const pick = h('select', { 'aria-label': 'Year', onChange: (ev) => { ctx.ui.year = ev.target.value; ctx.rerender(); } }, years.map((y) => h('option', { value: y, selected: y === ctx.ui.year }, y)));
  const msg = h('p', { class: 'issues' });
  const s = session();
  const actions = h('div', { class: 'row actions' },
    h('button', { class: 'primary', onClick: () => download(`rd-report-${r.year}.csv`, reportTable(r).map((row) => row.map(csvCell).join(',')).join('\n'), 'text/csv') }, 'Download CSV'),
    h('button', { disabled: !s.signedIn, onClick: async () => { msg.className = 'issues muted'; msg.textContent = 'Sending to Sheet...'; try { msg.className = 'issues'; msg.textContent = await syncNow(ctx, { create: true }); ctx.rerender(); } catch (e) { msg.className = 'issues err-text'; msg.textContent = e.message; } } }, 'Send to Google Sheet'));
  const fmt = (n) => (n ? n.toFixed(2).replace(/\.?0+$/, '') : '0');
  const line = (label, x, strong) => h('div', { class: `rline${strong ? ' strong' : ''}` }, h('span', { class: 'rl' }, label), h('span', { class: 'rn rd' }, fmt(x.rdH)), h('span', { class: 'rn' }, fmt(x.nonrdH)), h('span', { class: 'rn' }, `${x.rdPct}%`));
  const head = h('div', { class: 'rline rhead' }, h('span', { class: 'rl' }, ''), h('span', { class: 'rn' }, 'R&D h'), h('span', { class: 'rn' }, 'Non-R&D h'), h('span', { class: 'rn' }, 'R&D %'));
  const root = h('div', {},
    h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', {}, 'Yearly report'), pick),
      h('p', { class: 'muted' }, 'Hours by person and project. Locked months use the values frozen at lock. Pending review time is shown but never counted as R&D.'),
      h('p', {}, `${r.entryCount} entries, ${fmt(r.totals.workedH)}h worked, ${fmt(r.totals.rdH)}h R&D (${r.totals.rdPct}%)`), actions, msg),
    h('section', { class: 'card' }, h('h3', {}, 'Checks'), h('ul', { class: 'plain' }, r.checks.map((c) => h('li', {}, chip(c.ok ? 'OK' : c.warn ? 'Check' : 'Fail', c.ok ? 'info' : 'bad'), ` ${c.msg}`)))));
  if (!r.rows.length) { root.append(h('section', { class: 'card' }, h('p', { class: 'muted' }, 'No time recorded in this year yet.'))); return root; }
  for (const p of r.people) {
    root.append(h('section', { class: 'card report' }, h('h3', {}, p.personName), head.cloneNode(true),
      r.rows.filter((x) => x.person === p.person).map((x) => line(x.project, x)), line('Total', p, true),
      p.pendingH ? h('p', { class: 'muted' }, `${fmt(p.pendingH)}h pending review not counted.`) : null));
  }
  root.append(h('section', { class: 'card report' }, h('h3', {}, 'By project'), head.cloneNode(true), r.projects.map((x) => line(x.project, x)), line('All projects', r.totals, true)));
  return root;
}
