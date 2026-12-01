import { h, chip } from './dom.js';
import { listTeams, createTeam, setTeamLeader, renameTeam, disbandTeam, updatePerson, visiblePeople } from '../store.js';

// Teams: a name and one leader. Everyone whose team is that name is a member. Admin only to change.
export function teamsSection(ctx, { title = 'Teams' } = {}) {
  const { state } = ctx;
  const by = ctx.signedInAs ? ctx.actor() : undefined;
  const canEdit = by === undefined || (by && by.role === 'admin');
  const actorId = ctx.actorId() || 'setup';
  const run = (r) => { if (r.ok) ctx.commit(); else { ctx.toast(r.issues[0].msg, true); ctx.rerender(); } };
  const people = by === undefined ? state.people : visiblePeople(state, by);
  const teams = listTeams(state).filter((t) => by === undefined || by.role === 'admin' || t.members.some((m) => m.id === by.id));
  const sec = h('section', { class: 'card' }, h('h3', {}, title),
    h('p', { class: 'muted' }, 'A team has a name and one leader. Everyone on the team is a member. The leader sees and can fix their members\' time and approves their periods. Admins see every team.'));
  const sel = (opts, value, label, onChange, blank) => h('select', { class: 'small', 'aria-label': label, onChange: (ev) => onChange(ev.target.value) },
    blank ? h('option', { value: '' }, blank) : null, opts.map((p) => h('option', { value: p.id, selected: p.id === value }, p.name)));
  if (!teams.length) sec.append(h('p', { class: 'muted' }, 'No teams yet.'));
  for (const t of teams) {
    const others = state.people.filter((p) => !t.members.some((m) => m.id === p.id));
    sec.append(h('div', { class: 'teamrow' },
      h('div', { class: 'row between' }, h('strong', {}, t.name), t.leader ? chip(`Leader: ${t.leader.name}`, 'info') : chip('No leader', 'warn')),
      h('ul', { class: 'plain' }, t.members.map((m) => h('li', {}, `${m.name} `, m.role === 'leader' ? chip('Leader') : m.role === 'admin' ? chip('Admin') : null,
        canEdit ? h('button', { class: 'small', onClick: () => run(updatePerson(state, m.id, { team: '' }, by, actorId)) }, 'Remove') : null))),
      canEdit ? h('div', { class: 'row actions' },
        sel(t.members, t.leader && t.leader.id, `Leader of ${t.name}`, (id) => run(setTeamLeader(state, t.name, id, by, actorId)), t.leader ? null : 'Pick leader'),
        others.length ? sel(others, '', `Add to ${t.name}`, (id) => id && run(updatePerson(state, id, { team: t.name }, by, actorId)), '+ Add member') : null,
        h('button', { class: 'small', onClick: () => { const v = prompt(`New name for team ${t.name}`, t.name); if (v === null) return; run(renameTeam(state, t.name, v, by, actorId)); } }, 'Rename'),
        h('button', { class: 'small danger', onClick: () => { if (confirm(`Disband ${t.name}? Members keep their entries and become team-less.`)) run(disbandTeam(state, t.name, by, actorId)); } }, 'Disband')) : null));
  }
  const free = people.filter((p) => !p.team);
  if (free.length) sec.append(h('p', { class: 'muted' }, `Not on a team: ${free.map((p) => p.name).join(', ')}.`));
  if (canEdit) {
    const name = h('input', { type: 'text', placeholder: 'New team name', required: true });
    const leader = h('select', { 'aria-label': 'Team leader' }, state.people.map((p) => h('option', { value: p.id }, `${p.name}`)));
    const msg = h('p', { class: 'issues err-text' });
    sec.append(h('form', { class: 'inline', onSubmit: (ev) => { ev.preventDefault(); const r = createTeam(state, name.value, leader.value, by, actorId); if (r.ok) ctx.commit(); else msg.textContent = r.issues[0].msg; } },
      name, h('label', { class: 'who' }, h('span', { class: 'sr' }, 'Leader'), leader), h('button', {}, 'Create team'), msg));
    sec.append(h('p', { class: 'muted' }, 'Pick the leader when you create the team. You can change them any time.'));
  }
  return sec;
}
