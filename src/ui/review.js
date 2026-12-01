import { h, chip } from './dom.js';
import { periodChecks } from '../validate.js';
import { lockPeriod, returnPeriod, reopenPeriod, canReview, scopedState } from '../store.js';

export function reviewView(ctx) {
  const { state } = ctx;
  const actor = ctx.actor();
  const root = h('div', {});
  if (!actor) return root;
  if (actor.role === 'member') {
    root.append(h('div', { class: 'card' }, h('p', {}, 'Review is for team leaders and admins. Members see only their own entries.'),
      h('p', { class: 'muted' }, 'Without Google sign-in, roles are a convenience on one device. Sign in on the Data tab to tie your role to your email.')));
    return root;
  }
  const personName = (id) => (state.people.find((p) => p.id === id) || {}).name || id;
  const mine = (p) => canReview(state, actor, p.person);
  const submitted = state.periods.filter((p) => p.status === 'submitted' && mine(p));
  const locked = state.periods.filter((p) => p.status === 'locked' && mine(p));
  const proposals = state.items.filter((i) => i.proposal);

  root.append(h('section', { class: 'card' }, h('h3', {}, 'Submitted periods'),
    submitted.length ? submitted.map((p) => periodCard(ctx, p, actor, personName)) : h('p', { class: 'muted' }, 'Nothing waiting.')));
  root.append(h('section', { class: 'card' }, h('h3', {}, 'Work items awaiting review'),
    proposals.length ? h('ul', { class: 'plain' }, proposals.map((i) => h('li', {}, `${i.key}: ${i.title}`))) : h('p', { class: 'muted' }, actor.role === 'admin' ? 'None. Review them on the Items tab.' : 'None. An admin decides work items.')));
  root.append(h('section', { class: 'card' }, h('h3', {}, 'Locked periods'),
    locked.length ? locked.map((p) => {
      const reason = h('input', { type: 'text', placeholder: 'Reason for reopening' });
      const m = h('p', { class: 'issues err-text' });
      return h('div', { class: 'sub' }, h('strong', {}, `${personName(p.person)} ${p.month}`), ` locked ${p.approvedAt ? p.approvedAt.slice(0, 10) : ''}`, p.amendments.length ? chip(`${p.amendments.length} amendment(s)`, 'info') : null,
        reason, m, h('button', { onClick: () => { const r = reopenPeriod(state, p.person, p.month, actor, reason.value); if (!r.ok) { m.textContent = r.issues[0].msg; return; } ctx.commit(); } }, 'Reopen'));
    }) : h('p', { class: 'muted' }, 'No locked periods.')));

  root.append(h('section', { class: 'card' }, h('h3', {}, 'Audit trail (latest 40)'),
    h('ul', { class: 'plain audit' }, scopedState(state, actor).audit.slice(-40).reverse().map((a) => h('li', {}, `${a.ts.slice(0, 16).replace('T', ' ')} · ${personName(a.actor)} · ${a.action} ${a.kind} ${a.refId}`)))));
  return root;
}

function periodCard(ctx, p, actor, personName) {
  const { state } = ctx;
  const checks = periodChecks(state, p.person, p.month, { today: ctx.today() });
  const note = h('input', { type: 'text', placeholder: 'Note if returning' });
  const m = h('p', { class: 'issues err-text' });
  return h('div', { class: 'sub' }, h('strong', {}, `${personName(p.person)} ${p.month}`), ` submitted ${p.submittedAt ? p.submittedAt.slice(0, 10) : ''}`,
    checks.blockers.length ? h('ul', { class: 'issues' }, checks.blockers.map((b) => h('li', { class: 'err' }, b.msg))) : null,
    p.ack.length ? h('details', {}, h('summary', {}, `${p.ack.length} flagged days acknowledged`), h('ul', { class: 'issues' }, p.ack.map((a) => h('li', { class: 'warn' }, a)))) : null,
    note, m,
    h('div', { class: 'row actions' },
      h('button', { class: 'primary', onClick: () => { const r = lockPeriod(state, p.person, p.month, actor, { today: ctx.today() }); if (!r.ok) { m.textContent = r.issues[0].msg; return; } ctx.commit(); ctx.toast('Period approved and locked.'); } }, 'Approve and lock'),
      h('button', { onClick: () => { const r = returnPeriod(state, p.person, p.month, actor, note.value); if (!r.ok) { m.textContent = r.issues[0].msg; return; } ctx.commit(); } }, 'Return')));
}
