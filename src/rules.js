// The fixed rules of the model. Five categories only. The project decides the category and the
// billable flag. Lunch and leave are first-class, not free text.

export const CATEGORIES = Object.freeze({
  rd: 'R&D',
  nonrd: 'Non-R&D',
  interruption: 'Interruption',
  lunch: 'Lunch',
  off: 'Off',
});
export const CATEGORY_KEYS = Object.freeze(Object.keys(CATEGORIES));

// Only R&D and Non-R&D time is billable. Lunch, Off and Interruption never are.
export const BILLABLE = Object.freeze({ rd: true, nonrd: true, interruption: false, lunch: false, off: false });
// "Worked hours" for reports: R&D plus Non-R&D only.
export const WORKED = Object.freeze({ rd: true, nonrd: true, interruption: false, lunch: false, off: false });

export const STATUS = Object.freeze({
  NEEDS_REVIEW: 'needs_review',
  QUALIFIES: 'qualifies',
  DOES_NOT_QUALIFY: 'does_not_qualify',
});
export const STATUS_LABEL = Object.freeze({
  needs_review: 'Needs review',
  qualifies: 'Qualifies',
  does_not_qualify: 'Does not qualify',
});

// The five Frascati criteria, in plain words for software work.
export const CRITERIA = Object.freeze([
  { key: 'novel', label: 'Novel', hint: 'What is new compared with existing products and the current state of the art, not just new to us?' },
  { key: 'creative', label: 'Creative', hint: 'What original concept or approach is involved, beyond applying a known pattern?' },
  { key: 'uncertain', label: 'Uncertain', hint: 'What could not be known in advance, and why could a competent professional not simply look it up?' },
  { key: 'systematic', label: 'Systematic', hint: 'How is the work planned and recorded: hypotheses, experiments, results?' },
  { key: 'transferable', label: 'Transferable', hint: 'How are the results recorded so they can be reproduced or built on?' },
]);

export const SYSTEM_PROJECTS = Object.freeze([
  { id: 'sys-personal', name: 'Personal', category: 'lunch', system: true },
  { id: 'sys-leave', name: 'Leave', category: 'off', system: true },
  { id: 'sys-interruptions', name: 'Interruptions', category: 'interruption', system: true },
]);

export const DEFAULT_SETTINGS = Object.freeze({
  expectedHours: 8,      // a normal day without lunch recorded; 9 with lunch recorded is also fine
  minDayHours: 7,        // below this on a worked weekday is flagged (all categories counted)
  maxDayHours: 10,       // above this is flagged
  timerLimitHours: 10,   // a running timer past this must be corrected on stop
  backdateDays: 14,      // older entries need a reason
  minEntryMinutes: 1,
});

export function isBillable(category) { return BILLABLE[category] === true; }

export function newId(prefix = 'id') {
  const r = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${r}`;
}

// Resolve an entry's derived fields from its project and work item. Never chosen on the entry itself.
export function deriveEntry(state, entry) {
  const project = state.projects.find((p) => p.id === entry.projectId);
  if (!project) return { category: null, billable: false, tag: 'Unknown', pending: false, item: null, project: null };
  const item = entry.itemKey ? state.items.find((i) => i.key === entry.itemKey) : null;
  let tag = CATEGORIES[project.category];
  let pending = false;
  if (project.category === 'rd') {
    const status = item ? item.qualification.status : STATUS.NEEDS_REVIEW;
    if (status === STATUS.QUALIFIES) tag = 'R&D';
    else if (status === STATUS.NEEDS_REVIEW) { tag = 'Pending review'; pending = true; }
    else tag = 'Non-R&D';
  }
  return { category: project.category, billable: isBillable(project.category), tag, pending, item, project };
}
