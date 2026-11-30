// Yearly report: R&D vs Non-R&D per person and per project. Pure functions, no DOM.
// Locked entries use the values frozen at lock time, so a later qualification change cannot move them.
import { entryMinutes } from './validate.js';
import { deriveEntry } from './rules.js';

const round2 = (n) => Math.round(n * 100) / 100;
const hrs = (m) => round2(m / 60);

function bucketOf(state, e) {
  if (e.frozen) {
    const t = e.frozen.derivedTag;
    if (t === 'R&D') return 'rd';
    if (t === 'Non-R&D') return 'nonrd';
    if (t === 'Pending review') return 'pending';
    return 'other';
  }
  const d = deriveEntry(state, e);
  if (!d.project) return 'unknown';
  if (d.tag === 'R&D') return 'rd';
  if (d.tag === 'Non-R&D') return 'nonrd';
  if (d.tag === 'Pending review') return 'pending';
  return 'other'; // lunch, leave, interruptions
}

export function buildReport(state, year) {
  const y = String(year);
  const entries = state.entries.filter((e) => (e.date || '').startsWith(y));
  const rows = new Map();
  const personName = (id) => (state.people.find((p) => p.id === id) || {}).name || id;
  const projName = (id) => (state.projects.find((p) => p.id === id) || {}).name || `Unknown (${id})`;
  let totalMinutes = 0;
  for (const e of entries) {
    const m = entryMinutes(e);
    totalMinutes += m;
    const k = `${e.person}|${e.projectId}`;
    if (!rows.has(k)) rows.set(k, { person: e.person, personName: personName(e.person), projectId: e.projectId, project: projName(e.projectId), rd: 0, nonrd: 0, pending: 0, other: 0, unknown: 0 });
    rows.get(k)[bucketOf(state, e)] += m;
  }
  const list = [...rows.values()].sort((a, b) => a.personName.localeCompare(b.personName) || a.project.localeCompare(b.project));
  const finish = (r) => {
    const worked = r.rd + r.nonrd + r.pending;
    return { ...r, rdH: hrs(r.rd), nonrdH: hrs(r.nonrd), pendingH: hrs(r.pending), otherH: hrs(r.other + r.unknown), workedH: hrs(worked), rdPct: worked ? Math.round((r.rd / worked) * 1000) / 10 : 0 };
  };
  const sum = (arr) => arr.reduce((a, r) => ({ rd: a.rd + r.rd, nonrd: a.nonrd + r.nonrd, pending: a.pending + r.pending, other: a.other + r.other, unknown: a.unknown + r.unknown }), { rd: 0, nonrd: 0, pending: 0, other: 0, unknown: 0 });
  const rowsOut = list.map(finish);
  const people = [...new Set(list.map((r) => r.person))].map((id) => ({ person: id, personName: personName(id), ...finish({ person: id, project: '', ...sum(list.filter((r) => r.person === id)) }) }));
  const projects = [...new Set(list.map((r) => r.projectId))].map((id) => finish({ projectId: id, project: projName(id), ...sum(list.filter((r) => r.projectId === id)) })).sort((a, b) => a.project.localeCompare(b.project));
  const totals = finish({ ...sum(list) });

  const checks = [];
  const grand = totals.rd + totals.nonrd + totals.pending + totals.other + totals.unknown;
  checks.push({ code: 'reconcile', ok: grand === totalMinutes, msg: grand === totalMinutes ? `All ${entries.length} entries are accounted for (${hrs(totalMinutes)}h).` : `Report total ${hrs(grand)}h differs from entries total ${hrs(totalMinutes)}h.` });
  const peopleSum = people.reduce((a, p) => a + p.rd + p.nonrd + p.pending + p.other + p.unknown, 0);
  const projSum = projects.reduce((a, p) => a + p.rd + p.nonrd + p.pending + p.other + p.unknown, 0);
  checks.push({ code: 'cross', ok: peopleSum === grand && projSum === grand, msg: peopleSum === grand && projSum === grand ? 'Per-person and per-project totals agree.' : 'Per-person and per-project totals do not agree.' });
  checks.push({ code: 'pending', ok: totals.pending === 0, warn: true, msg: totals.pending === 0 ? 'No time is waiting on a work item review.' : `${hrs(totals.pending)}h is on work items still awaiting review. It is not counted as R&D.` });
  checks.push({ code: 'unknown', ok: totals.unknown === 0, msg: totals.unknown === 0 ? 'Every entry belongs to a known project.' : `${hrs(totals.unknown)}h is on projects that no longer exist.` });
  const open = new Set();
  for (const e of entries) {
    const per = state.periods.find((p) => p.person === e.person && e.date >= p.from && e.date <= p.to);
    if (!per || per.status !== 'locked') open.add(`${personName(e.person)} ${e.date.slice(0, 7)}`);
  }
  checks.push({ code: 'locked', ok: open.size === 0, warn: true, msg: open.size === 0 ? 'Every month with time is locked.' : `${open.size} person-month(s) not locked yet: ${[...open].sort().slice(0, 6).join(', ')}${open.size > 6 ? ', ...' : ''}.` });
  const amended = state.periods.filter((p) => p.month.startsWith(y) && p.amendments.length).length;
  checks.push({ code: 'amend', ok: true, msg: amended ? `${amended} period(s) were reopened after locking. See the audit trail.` : 'No period was reopened after locking.' });
  return { year: y, rows: rowsOut, people, projects, totals, checks, entryCount: entries.length };
}

export function reportTable(r) {
  const head = ['Person', 'Project', 'R&D hours', 'Non-R&D hours', 'Pending review hours', 'Worked hours', 'R&D %', 'Lunch/leave/interruption hours'];
  const out = [[`R&D report ${r.year}`], head];
  for (const row of r.rows) out.push([row.personName, row.project, row.rdH, row.nonrdH, row.pendingH, row.workedH, row.rdPct, row.otherH]);
  out.push([]); out.push(['Totals per person']);
  for (const p of r.people) out.push([p.personName, '', p.rdH, p.nonrdH, p.pendingH, p.workedH, p.rdPct, p.otherH]);
  out.push([]); out.push(['Totals per project']);
  for (const p of r.projects) out.push(['', p.project, p.rdH, p.nonrdH, p.pendingH, p.workedH, p.rdPct, p.otherH]);
  out.push([]); out.push(['Grand total', '', r.totals.rdH, r.totals.nonrdH, r.totals.pendingH, r.totals.workedH, r.totals.rdPct, r.totals.otherH]);
  out.push([]); out.push(['Reconciliation checks']);
  for (const c of r.checks) out.push([c.ok ? 'OK' : (c.warn ? 'CHECK' : 'FAIL'), c.msg]);
  return out;
}
