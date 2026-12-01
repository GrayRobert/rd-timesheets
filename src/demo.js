// Generic demo data. Invented names and projects only.
import { createState, addPerson, addProject, addItem, proposeQualification, addHoliday } from './store.js';

export function demoState() {
  const s = createState();
  const a = addPerson(s, { name: 'Alex (member)', role: 'member', team: 'Platform' }, 'demo').person;
  const r = addPerson(s, { name: 'Sam (admin)', role: 'admin', team: 'Platform' }, 'demo').person;
  const core = addProject(s, { name: 'Platform - Core services', category: 'rd' }, 'demo').project;
  addProject(s, { name: 'Platform - Maintenance', category: 'nonrd' }, 'demo');
  addProject(s, { name: 'General - Email and checks', category: 'nonrd' }, 'demo');
  addItem(s, { key: 'PLAT-1', title: 'Evaluate a new approach to rate calculation', projectId: core.id }, 'demo');
  addItem(s, { key: 'PLAT-2', title: 'Restyle the settings page', projectId: core.id }, 'demo');
  addItem(s, { key: 'PLAT-3', title: 'Prototype a sync engine', projectId: core.id }, 'demo');
  proposeQualification(s, 'PLAT-1', {
    status: 'qualifies', reason: 'Outcome could not be predicted from existing techniques.',
    answers: { novel: 'No known implementation handles our case.', creative: 'Combines two approaches in a new way.', uncertain: 'Unknown whether latency targets are reachable.', systematic: 'Spike, benchmark, record results.', transferable: 'Findings written up in the design notes.' },
  }, r);
  proposeQualification(s, 'PLAT-2', { status: 'does_not_qualify', reason: 'Layout and styling work using known techniques.', answers: {} }, r);
  void a;
  addHoliday(s, { date: '2026-12-25', name: 'Christmas Day' }, 'demo');
  return s;
}
