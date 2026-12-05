import { h, field, issueList, chip } from './dom.js';
import { validateEntry, hasErrors } from '../validate.js';
import { saveEntry } from '../store.js';
import { STATUS_LABEL, CATEGORIES } from '../rules.js';

// A live-validated entry form. Rules run on every input; Save is disabled while there are blockers.
export function entryForm(ctx, draft, { onSaved, onCancel, title, onDelete } = {}) {
  const { state } = ctx;
  const d = { override: '', parkPending: false, ...draft };

  const date = h('input', { type: 'date', value: d.date, required: true });
  const start = h('input', { type: 'time', value: d.start || '' });
  const end = h('input', { type: 'time', value: d.end || '' });
  const project = h('select', {}, h('option', { value: '' }, 'Choose project'),
    state.projects.filter((p) => !p.archived || p.id === d.projectId).map((p) => h('option', { value: p.id, selected: p.id === d.projectId }, `${p.name} (${CATEGORIES[p.category]})`)));
  const item = h('select', {});
  const desc = h('input', { type: 'text', value: d.description || '', placeholder: 'What did you do?', autocomplete: 'off' });
  const override = h('input', { type: 'text', value: d.override || '', placeholder: 'Reason' });
  const park = h('input', { type: 'checkbox', checked: d.parkPending });
  const overrideField = field('Reason for this day', override);
  const parkField = h('label', { class: 'check' }, park, ' Park as pending (blocks locking until the work item is reviewed)');
  const itemField = field('Work item', item);
  const issuesEl = h('div', { class: 'issues-wrap', 'aria-live': 'polite' });
  const saveBtn = h('button', { class: 'primary', type: 'submit' }, d.id ? 'Save changes' : 'Save entry');
  const hint = h('p', { class: 'hint derived' });

  const read = () => ({
    ...d, date: date.value, start: start.value, end: end.value, projectId: project.value,
    itemKey: itemField.hidden ? '' : item.value, description: desc.value, override: override.value, parkPending: park.checked,
  });

  function fillItems() {
    const pr = state.projects.find((p) => p.id === project.value);
    const show = pr && pr.category === 'rd';
    const current = item.value || d.itemKey || '';
    item.replaceChildren(h('option', { value: '' }, 'Choose work item'),
      ...state.items.filter((i) => i.projectId === project.value).map((i) =>
        h('option', { value: i.key, selected: i.key === current }, `${i.key}: ${i.title} [${STATUS_LABEL[i.qualification.status]}]`)));
    itemField.hidden = !show;
  }

  function refresh() {
    fillItems();
    const e = read();
    const issues = validateEntry(state, e, { today: ctx.today(), exceptId: d.id });
    const needsOverride = issues.some((i) => i.code === 'override');
    overrideField.hidden = !(needsOverride || override.value);
    parkField.hidden = !(issues.some((i) => i.code === 'item_pending' || i.code === 'pending'));
    const pr = state.projects.find((p) => p.id === e.projectId);
    hint.replaceChildren();
    if (pr) {
      const tag = pr.category === 'rd' ? 'R&D only if the work item qualifies' : CATEGORIES[pr.category];
      hint.append('Category: ', chip(tag), ' Billable: ', chip(pr.billable ? 'yes' : 'no'));
    }
    issuesEl.replaceChildren(issueList(issues));
    saveBtn.disabled = hasErrors(issues);
  }

  const form = h('form', { class: 'card entry-form', novalidate: true, onSubmit: (ev) => {
    ev.preventDefault();
    const res = saveEntry(state, read(), ctx.actorId(), { today: ctx.today() });
    if (!res.ok) { refresh(); return; }
    ctx.commit();
    ctx.toast(d.id ? 'Entry updated.' : 'Entry saved.');
    onSaved?.(res.entry);
  } },
  h('h3', {}, title || (d.id ? 'Edit entry' : 'Add time')),
  h('div', { class: 'row' }, field('Date', date), field('Start', start), field('End', end)),
  field('Project', project),
  itemField,
  field('Description', desc),
  hint,
  overrideField, parkField,
  issuesEl,
  h('div', { class: 'row actions' }, saveBtn, onCancel ? h('button', { type: 'button', onClick: onCancel }, 'Cancel') : null,
    d.id && onDelete ? h('button', { type: 'button', class: 'danger', onClick: onDelete }, 'Delete') : null));

  for (const c of [date, start, end, project, item, desc, override, park]) { c.addEventListener('input', refresh); c.addEventListener('change', refresh); }
  refresh();
  return form;
}
