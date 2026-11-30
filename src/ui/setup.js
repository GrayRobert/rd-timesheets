import { h, field, chip } from './dom.js';
import { CATEGORIES } from '../rules.js';
import { updatePerson, addPerson, addProject, addLeave, removeLeave, addHoliday, removeHoliday } from '../store.js';

function simpleForm(onSubmit, ...controls) {
  const msg = h('p', { class: 'issues err-text' });
  return h('form', { class: 'inline', onSubmit: (ev) => { ev.preventDefault(); const r = onSubmit(); if (r && !r.ok) { msg.textContent = r.issues[0].msg; return; } } }, ...controls, h('button', {}, 'Add'), msg);
}

export function setupView(ctx) {
  const { state } = ctx;
  const root = h('div', {});
  const actorId = ctx.actorId() || 'setup';
  const personName = (id) => (state.people.find((p) => p.id === id) || {}).name || id;

  // People
  const name = h('input', { type: 'text', placeholder: 'Name', required: true });
  const role = h('select', {}, h('option', { value: 'engineer' }, 'Engineer'), h('option', { value: 'reviewer' }, 'Reviewer'));
  const email = h('input', { type: 'email', placeholder: 'Google email (optional)' });
  const by = ctx.signedInAs ? ctx.actor() : undefined; // when signed in, only reviewers may edit people
  const canEdit = by === undefined || (by && by.role === 'reviewer');
  const personRow = (p) => h('li', {}, `${p.name} `, chip(p.role), p.email ? chip(p.email, 'info') : null,
    canEdit ? h('button', { class: 'small', onClick: () => { const v = prompt(`Google email for ${p.name} (blank to clear)`, p.email || ''); if (v === null) return; const r = updatePerson(state, p.id, { email: v }, by, actorId); if (r.ok) ctx.commit(); else ctx.toast(r.issues[0].msg, true); } }, 'Email') : null,
    canEdit ? h('button', { class: 'small', onClick: () => { const r = updatePerson(state, p.id, { role: p.role === 'reviewer' ? 'engineer' : 'reviewer' }, by, actorId); if (r.ok) ctx.commit(); else ctx.toast(r.issues[0].msg, true); } }, p.role === 'reviewer' ? 'Make engineer' : 'Make reviewer') : null);
  root.append(h('section', { class: 'card' }, h('h3', {}, 'People'),
    h('p', { class: 'muted' }, ctx.signedInAs ? 'Signed in with Google: roles are tied to each person\'s email, and only a reviewer can change them.' : 'Add a Google email to each person. Once someone signs in with Google, their role comes from this list.'),
    h('ul', { class: 'plain' }, state.people.map(personRow)),
    !canEdit ? null : simpleForm(() => { const r = addPerson(state, { name: name.value, role: role.value, email: email.value }, actorId); if (r.ok) { if (!ctx.ui.actor) ctx.setActor(r.person.id); ctx.commit(); } return r; }, name, role, email)));

  // Projects
  const pname = h('input', { type: 'text', placeholder: 'Project name', required: true });
  const cat = h('select', {}, Object.entries(CATEGORIES).map(([k, v]) => h('option', { value: k }, v)));
  root.append(h('section', { class: 'card' }, h('h3', {}, 'Projects'),
    h('p', { class: 'muted' }, 'The project decides the category and the billable flag. Five categories only. Only R&D and Non-R&D are billable. An R&D-eligible project counts as R&D only for work items that pass the qualification test.'),
    h('ul', { class: 'plain' }, state.projects.map((p) => h('li', {}, `${p.name} `, chip(CATEGORIES[p.category], p.category), p.billable ? chip('billable') : null, p.system ? chip('built in', 'info') : null))),
    simpleForm(() => { const r = addProject(state, { name: pname.value, category: cat.value }, actorId); if (r.ok) ctx.commit(); return r; }, pname, cat)));

  // Leave
  const lp = h('select', {}, state.people.map((p) => h('option', { value: p.id }, p.name)));
  const ld = h('input', { type: 'date', required: true });
  const lt = h('select', {}, ['annual leave', 'sick', 'public holiday', 'other'].map((t) => h('option', { value: t }, t)));
  const lh = h('input', { type: 'number', min: '1', max: '12', step: '0.25', placeholder: `Hours (${state.settings.expectedHours})` });
  root.append(h('section', { class: 'card' }, h('h3', {}, 'Leave'),
    h('p', { class: 'muted' }, 'Adding leave generates the Off entry. Leave days are not flagged as missing.'),
    h('ul', { class: 'plain' }, state.leave.slice().sort((a, b) => a.date.localeCompare(b.date)).map((l) => h('li', {}, `${l.date} ${personName(l.person)} ${l.type} (${l.hours}h) `,
      h('button', { class: 'small danger', onClick: () => { const r = removeLeave(state, l.id, actorId); if (r.ok) ctx.commit(); else ctx.toast(r.issues[0].msg, true); } }, 'Remove')))),
    simpleForm(() => { const r = addLeave(state, { person: lp.value, date: ld.value, type: lt.value, hours: lh.value }, actorId); if (r.ok) ctx.commit(); return r; }, lp, ld, lt, lh)));

  // Holidays
  const hd = h('input', { type: 'date', required: true });
  const hn = h('input', { type: 'text', placeholder: 'Name' });
  root.append(h('section', { class: 'card' }, h('h3', {}, 'Public holidays'),
    h('p', { class: 'muted' }, 'A holiday is missing for everyone and is not flagged.'),
    h('ul', { class: 'plain' }, state.holidays.slice().sort((a, b) => a.date.localeCompare(b.date)).map((x) => h('li', {}, `${x.date} ${x.name} `, h('button', { class: 'small danger', onClick: () => { removeHoliday(state, x.date, actorId); ctx.commit(); } }, 'Remove')))),
    simpleForm(() => { const r = addHoliday(state, { date: hd.value, name: hn.value }, actorId); if (r.ok) ctx.commit(); return r; }, hd, hn)));

  // Settings
  const set = state.settings;
  const mk = (key, label) => { const i = h('input', { type: 'number', step: '0.5', min: '0', value: String(set[key]) }); i.addEventListener('change', () => { const v = Number(i.value); if (v >= 0) { set[key] = v; ctx.save(); ctx.toast('Saved.'); } }); return field(label, i); };
  root.append(h('section', { class: 'card' }, h('h3', {}, 'Rules'),
    h('div', { class: 'row' }, mk('minDayHours', 'Flag days under (h)'), mk('maxDayHours', 'Flag days over (h)')),
    h('div', { class: 'row' }, mk('timerLimitHours', 'Timer limit (h)'), mk('backdateDays', 'Backdate limit (days)')),
    h('p', { class: 'muted' }, 'A normal day is 8 hours with no lunch recorded, or 9 with lunch recorded. The "under" check counts every category.')));
  return root;
}
