import { h, field, issueList, chip } from './dom.js';
import { CRITERIA, STATUS, STATUS_LABEL } from '../rules.js';
import { addItem, proposeQualification, reviewProposal } from '../store.js';
import { entryMinutes } from '../validate.js';
import { fmtHours } from '../dates.js';

export function itemsView(ctx) {
  const { state } = ctx;
  const actor = ctx.actor();
  const root = h('div', {});
  if (!actor) return root;
  const rdProjects = state.projects.filter((p) => p.category === 'rd' && !p.archived);

  const key = h('input', { type: 'text', placeholder: 'Ticket key, e.g. PROJ-12', required: true });
  const title = h('input', { type: 'text', placeholder: 'Title', required: true });
  const project = h('select', {}, rdProjects.map((p) => h('option', { value: p.id }, p.name)));
  const msg = h('p', { class: 'issues err-text' });
  root.append(h('form', { class: 'card', onSubmit: (ev) => {
    ev.preventDefault();
    const r = addItem(state, { key: key.value, title: title.value, projectId: project.value }, actor.id);
    if (!r.ok) { msg.textContent = r.issues[0].msg; return; }
    ctx.commit(); ctx.toast(`${r.item.key} added. It needs review before R&D time can be booked.`);
  } }, h('h3', {}, 'Add work item'),
  rdProjects.length ? [h('div', { class: 'row' }, field('Key', key), field('Title', title)), field('R&D-eligible project', project), msg, h('button', { class: 'primary' }, 'Add work item')]
    : h('p', { class: 'muted' }, 'Create a project with category R&D in Setup first. Work items live on R&D-eligible projects.')));

  const items = state.items.slice().sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  root.append(h('p', { class: 'muted' }, 'Qualification is decided once, on the work item. Time entries inherit it. An engineer proposes, a reviewer decides.'));
  for (const it of items) root.append(itemCard(ctx, it, actor));
  if (!items.length) root.append(h('p', { class: 'muted' }, 'No work items yet.'));
  return root;
}

function itemCard(ctx, it, actor) {
  const { state } = ctx;
  const q = it.qualification;
  const booked = state.entries.filter((e) => e.itemKey === it.key);
  const mins = booked.reduce((a, e) => a + entryMinutes(e), 0);
  const proj = state.projects.find((p) => p.id === it.projectId);
  const kind = q.status === STATUS.QUALIFIES ? 'rd' : q.status === STATUS.DOES_NOT_QUALIFY ? 'nonrd' : 'warn';

  const card = h('section', { class: 'card item' },
    h('div', { class: 'row between' }, h('strong', {}, `${it.key}: ${it.title}`), chip(STATUS_LABEL[q.status], kind)),
    h('p', { class: 'muted' }, `${proj ? proj.name : ''} · version ${q.version} · ${booked.length} entries, ${fmtHours(mins)} booked`),
    q.reason ? h('p', {}, `Reason: ${q.reason}`) : null);

  if (it.proposal) {
    const p = it.proposal;
    const by = state.people.find((x) => x.id === p.by);
    const note = h('input', { type: 'text', placeholder: 'Challenge note (required to challenge)' });
    const m = h('p', { class: 'issues err-text' });
    card.append(h('div', { class: 'banner' }, h('strong', {}, 'Proposal awaiting review: '), `${STATUS_LABEL[p.status]} (from ${by ? by.name : 'unknown'}). ${p.reason}`),
      actor.role === 'reviewer' ? h('div', {}, note, m, h('div', { class: 'row actions' },
        h('button', { class: 'primary', onClick: () => { const r = reviewProposal(state, it.key, { approve: true }, actor); if (!r.ok) { m.textContent = r.issues[0].msg; return; } ctx.commit(); ctx.toast(`Approved. ${r.affectedEntries} entries use this item.`); } }, 'Approve'),
        h('button', { onClick: () => { const r = reviewProposal(state, it.key, { approve: false, note: note.value }, actor); if (!r.ok) { m.textContent = r.issues[0].msg; return; } ctx.commit(); } }, 'Challenge'))) : h('p', { class: 'muted' }, 'Only a reviewer can approve.'));
  }
  if (it.challenges.length) { const c = it.challenges.at(-1); card.append(h('p', { class: 'muted' }, `Last challenge: ${c.note}`)); }

  // qualification form
  const status = h('select', {}, Object.entries(STATUS_LABEL).map(([v, l]) => h('option', { value: v, selected: v === (it.proposal?.status || q.status) }, l)));
  const reason = h('textarea', { rows: 2, placeholder: 'Reason (required for a decision)' }); reason.value = it.proposal?.reason || q.reason || '';
  const answers = {};
  const crit = CRITERIA.map((c) => {
    const ta = h('textarea', { rows: 2 }); ta.value = (it.proposal?.answers || q.answers || {})[c.key] || ''; answers[c.key] = ta;
    return field(c.label, ta, c.hint);
  });
  const out = h('div', {});
  const form = h('form', { onSubmit: (ev) => {
    ev.preventDefault();
    const input = { status: status.value, reason: reason.value, answers: Object.fromEntries(Object.entries(answers).map(([k, el]) => [k, el.value])) };
    const r = proposeQualification(state, it.key, input, actor);
    if (!r.ok) { out.replaceChildren(issueList(r.issues)); return; }
    ctx.commit(); ctx.toast(actor.role === 'reviewer' ? 'Decision recorded.' : 'Proposal sent for review.');
  } }, field('Outcome', status), crit, field('Reason', reason), out,
  h('button', { class: 'primary' }, actor.role === 'reviewer' ? 'Record decision' : 'Propose for review'));
  card.append(h('details', {}, h('summary', {}, q.version ? 'Re-run the test / edit' : 'Run the qualification test'), form));

  if (it.history.length) card.append(h('details', {}, h('summary', {}, `History (${it.history.length})`), h('ul', { class: 'plain' }, it.history.map((x) => h('li', {}, `v${x.version}: ${STATUS_LABEL[x.status]}. ${x.reason}`)))));
  return card;
}
