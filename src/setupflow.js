// Pure setup-flow logic (no DOM): step metadata, first-run check, auto-sync preferences and timing.
// Steps are data. To add a step later (projects, Jira, Confluence), append an entry here and a renderer in ui/wizard.js.
export const STEP_META = [
  { id: 'signin', title: 'Sign in', modes: null },
  { id: 'mode', title: 'Tracker', modes: null },
  { id: 'owner', title: 'You', modes: ['new'] },
  { id: 'people', title: 'People', modes: ['new'] },
  { id: 'teams', title: 'Teams', modes: ['new'] },
  { id: 'sheet', title: 'Sheet', modes: ['new'] },
  { id: 'prefs', title: 'Sync', modes: ['new'] },
  { id: 'pick', title: 'Pick Sheet', modes: ['join'] },
  { id: 'finish', title: 'Done', modes: null },
];

export const activeSteps = (mode) => STEP_META.filter((s) => !s.modes || (mode && s.modes.includes(mode)));

export const WIZARD_KEY = 'rdts.wizard';
export const PREFS_KEY = 'rdts.prefs';
export const DEFAULT_PREFS = Object.freeze({ autoSync: true, syncMinutes: 5 });
export const SYNC_CHOICES = [5, 10, 15, 30];

// The wizard opens by itself only on a raw app that has never finished or skipped it.
export function shouldOpenWizard(state, completed) {
  if (completed) return false;
  return state.people.length === 0 && state.entries.length === 0 && !(state.sync && state.sync.sheetId);
}

export function loadPrefs(storage = globalThis.localStorage) {
  try { const p = JSON.parse(storage.getItem(PREFS_KEY) || '{}'); return { ...DEFAULT_PREFS, ...p, syncMinutes: SYNC_CHOICES.includes(Number(p.syncMinutes)) ? Number(p.syncMinutes) : DEFAULT_PREFS.syncMinutes }; } catch { return { ...DEFAULT_PREFS }; }
}
export function savePrefs(prefs, storage = globalThis.localStorage) { try { storage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ } }

export const getCompletion = (storage = globalThis.localStorage) => { try { return storage.getItem(WIZARD_KEY) || ''; } catch { return ''; } };
export const setCompletion = (v, storage = globalThis.localStorage) => { try { storage.setItem(WIZARD_KEY, v); } catch { /* ignore */ } };

// Auto-sync is due when it is on, there is a Sheet, a signed-in token, no sync running, and the interval has passed.
export function syncDue({ prefs, hasSheet, signedIn, running, lastAt, now }) {
  if (!prefs.autoSync || !hasSheet || !signedIn || running) return false;
  return !lastAt || now - lastAt >= prefs.syncMinutes * 60000;
}

// Only redraw after a background sync when it cannot clobber what the user is typing.
export function safeToRedraw(ui, activeTag = '') {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(String(activeTag).toUpperCase())) return false;
  return !(ui.editing || ui.manual || ui.more || ui.draft || ui.quick);
}

// A silent re-sign-in attempt is due when the session is gone, a Sheet is linked or remembered, no sync is
// running, the user has not explicitly signed out, and the cooldown since the last attempt has passed.
export function silentTryDue({ signedIn, hasSheet, rememberedSheet, running, suppressed, lastTry, now, cooldownMs = 5 * 60000 }) {
  if (signedIn || running || suppressed || (!hasSheet && !rememberedSheet)) return false;
  return !lastTry || now - lastTry >= cooldownMs;
}
