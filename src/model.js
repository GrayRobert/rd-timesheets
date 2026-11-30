// Core data model. Plain objects, no dependencies.
// A work item carries the qualification outcome; time entries inherit it.

export const STATUS = Object.freeze({
  NEEDS_REVIEW: 'needs_review',
  QUALIFIES: 'qualifies',
  DOES_NOT_QUALIFY: 'does_not_qualify',
});

export function createStore() {
  return { items: [], entries: [] };
}

export function addItem(store, { key, title, status, reason }) {
  store.items.push({ key, title, status, reason: reason || '', version: 1 });
}

export function addEntry(store, entry) {
  store.entries.push({ ...entry, hours: Number(entry.hours) });
}

// Derived, never chosen per entry.
export function resultFor(store, entry) {
  const item = store.items.find((i) => i.key === entry.itemKey);
  return item ? item.status : STATUS.NEEDS_REVIEW;
}
