import { setCompletion, PREFS_KEY } from '../setupflow.js';
import { setWizardOpen } from './wizard.js';
import { h, download } from './dom.js';
import { exportJSON, importJSON, createState, scopedState } from '../store.js';
import { demoState } from '../demo.js';
import { entryMinutes } from '../validate.js';
import { deriveEntry } from '../rules.js';
import { hoursDecimal } from '../dates.js';
import { googleCard } from './google.js';

// Spreadsheet formula guard: a leading = + - @ tab or CR would be run as a formula.
export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function entriesCSV(state) {
  const head = ['Person', 'Date', 'Start', 'End', 'Hours', 'Project', 'Work item', 'Description', 'Category', 'Tag', 'Billable', 'Reason', 'Period status'];
  const rows = state.entries.slice().sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || ''))).map((e) => {
    const d = deriveEntry(state, e);
    const per = state.periods.find((p) => p.person === e.person && e.date >= p.from && e.date <= p.to);
    const person = state.people.find((p) => p.id === e.person);
    const tag = e.frozen ? e.frozen.derivedTag : d.tag;
    return [person ? person.name : e.person, e.date, e.start, e.end, hoursDecimal(entryMinutes(e)), d.project ? d.project.name : '', e.itemKey, e.description, d.category, tag, d.billable ? 'yes' : 'no', e.override, per ? per.status : 'open'];
  });
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
}

export function dataView(ctx) {
  const { state } = ctx;
  const msg = h('p', { class: 'issues' });
  const file = h('input', { type: 'file', accept: 'application/json,.json', onChange: async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    const r = importJSON(await f.text());
    if (!r.ok) { msg.className = 'issues err-text'; msg.textContent = r.error; return; }
    if (!confirm('Replace everything on this device with the imported file?')) return;
    ctx.replaceState(r.state); ctx.toast('Imported.');
  } });
  return h('div', {},
    h('section', { class: 'card' }, h('h3', {}, 'Your data'),
      h('p', { class: 'muted' }, 'Everything is stored in this browser. Export a JSON backup regularly. Nothing leaves this device unless you sign in with Google and sync to a Sheet.'),
      h('div', { class: 'row actions' },
        h('button', { class: 'primary', onClick: () => download(`rd-timesheets-${ctx.today()}.json`, exportJSON(state)) }, 'Export JSON'),
        h('button', { onClick: () => { const me = ctx.realActor(); download(`entries-${ctx.today()}.csv`, entriesCSV(ctx.signedInAs && me ? scopedState(state, me) : state), 'text/csv'); } }, 'Export entries CSV')),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Import JSON'), file), msg),
    googleCard(ctx),
    h('section', { class: 'card' }, h('h3', {}, 'Try it'),
      h('p', { class: 'muted' }, 'Demo data uses invented people and projects. Loading it replaces what is on this device.'),
      h('div', { class: 'row actions' },
        h('button', { onClick: () => { if (!state.people.length || confirm('Replace current data with demo data?')) { ctx.replaceState(demoState()); ctx.toast('Demo data loaded.'); } } }, 'Load demo data'),
        h('button', { class: 'danger', onClick: () => { if (confirm('Erase everything on this device? Export first if you need a copy.')) { ctx.replaceState(createState()); setCompletion(''); try { localStorage.removeItem(PREFS_KEY); } catch { /* ignore */ } setWizardOpen(ctx, true); ctx.toast('Cleared.'); } } }, 'Erase all'))),
    h('section', { class: 'card' }, h('h3', {}, 'About'),
      h('p', { class: 'muted' }, 'Early build, built AI-first. Not tax advice. Qualification decisions rest with you and your adviser.'),
      h('p', { class: 'muted' }, `Schema version ${state.schemaVersion}. ${state.entries.length} entries, ${state.audit.length} audit records.`)));
}
