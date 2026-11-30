import { STATUS } from './model.js';

// Returns a list of human readable problems. Empty list means valid.
export function validateItem(store, item) {
  const errors = [];
  if (store.items.some((i) => i.key === item.key)) errors.push(`Item ${item.key} already exists.`);
  const decided = item.status !== STATUS.NEEDS_REVIEW;
  if (decided && !item.reason.trim()) errors.push('A decision needs a reason.');
  return errors;
}

export function validateEntry(store, entry) {
  const errors = [];
  if (!store.items.some((i) => i.key === entry.itemKey)) errors.push('Pick a work item.');
  const hours = Number(entry.hours);
  if (!(hours > 0 && hours <= 24)) errors.push('Hours must be between 0 and 24.');
  if (!entry.description.trim()) errors.push('Description is required.');
  return errors;
}
