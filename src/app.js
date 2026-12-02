import { h } from './ui/dom.js';
import { load, save, createState } from './store.js';
import { deriveEntry } from './rules.js';
import { entryMinutes } from './validate.js';
import { todayLocal, monthOf } from './dates.js';
import { timeView } from './ui/time.js';
import { timesheetView } from './ui/timesheet.js';
import { itemsView } from './ui/items.js';
import { reviewView } from './ui/review.js';
import { setupView } from './ui/setup.js';
import { dataView } from './ui/data.js';
import { reportView } from './ui/report.js';
import { session } from './auth.js';
import { ensureSelf as ensureSelfRec, visiblePeople, canSee } from './store.js';
import { wizardView, setWizardOpen, wizardOpen } from './ui/wizard.js';
import { googleNeeds } from './ui/selfhost.js';
import { shouldOpenWizard, getCompletion } from './setupflow.js';
import { startAutoSync, onStatus, status as syncStatus, reconnect, syncQuiet, isDirty, repaint } from './autosync.js';
import { knownSheet } from './sheets.js';
import { demoState } from './demo.js';
import { initSheetDrag } from './ui/sheetdrag.js';

const ACTOR_KEY = 'rdts.actor';
const TABS = [['time', 'Timer', '◷'], ['timesheet', 'Timesheet', '▦'], ['items', 'Items', '◈'], ['review', 'Review', '✓'], ['setup', 'Setup', '⚙'], ['report', 'Report', '▤'], ['data', 'Data', '⇅']];
const MORE = ['report', 'setup', 'data'];

let state = load();
const ui = { route: (location.hash || '#time').slice(1), date: todayLocal(), month: monthOf(todayLocal()), actor: localStorage.getItem(ACTOR_KEY) || '', draft: null, draftNote: '', editing: null, manual: false, more: false, quick: null };
if (state.stoppedDraft) { ui.draft = state.stoppedDraft; ui.date = state.stoppedDraft.date; ui.draftNote = 'You have a stopped timer to save. Check the times, then save.'; }
if (!TABS.some(([k]) => k === ui.route)) ui.route = 'time';

const app = document.getElementById('app');
initSheetDrag();
const syncEl = h('button', { class: 'syncind', hidden: true, onClick: () => { const st = syncStatus.kind; if (st === 'expired') reconnect(ctx); else if (st === 'ok' && isDirty(state)) syncQuiet(ctx); else ctx.toast(syncStatus.text || 'Sync problem', st === 'error'); } });
// Header sync state. Signed out is calm: nothing is lost, changes stay on this device until you sign in.
function paintSync(st) {
  syncEl.hidden = st.kind === 'off';
  const dirty = isDirty(state);
  const two = (a, b) => [h('span', { class: 'sl' }, a), h('span', { class: 'sub' }, b)];
  syncEl.className = `syncind ${st.kind}${dirty ? ' dirty' : ''}`;
  syncEl.title = st.text || '';
  syncEl.replaceChildren(...(st.kind === 'syncing' ? [h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', { class: 'sl' }, 'Syncing')]
    : st.kind === 'ok' ? (dirty ? two('● Unsynced changes', 'Tap to sync now') : [h('span', { class: 'sl' }, '✓ ' + st.text)])
    : st.kind === 'expired' ? two('Signed out', dirty ? 'Changes kept on this device. Tap to sign in' : 'All changes synced. Tap to sign in')
    : st.kind === 'error' ? two('⚠ Sync failed', dirty ? 'Changes kept on this device. Tap for details' : 'Tap for details') : []));
}
// Gentle reconnect prompt: once per expiry, only with a linked Sheet, never over the wizard, a form or another sheet.
function maybeAskReconnect() {
  if (syncStatus.kind !== 'expired') { ui.askedReconnect = false; return; }
  if (ui.askedReconnect || ui.reconnect || !((state.sync && state.sync.sheetId) || knownSheet())) return;
  // The Timer's idle quick-start form always exists (ui.quick); it only counts as busy once it has content.
  const quickBusy = ui.quick && (ui.quick.desc || ui.quick.projectId || ui.quick.itemKey);
  if (wizardOpen() || ui.draft || ui.editing || ui.more || quickBusy || ui.manual) return;
  ui.askedReconnect = true; ui.reconnect = true; render();
}
onStatus((st) => { paintSync(st); maybeAskReconnect(); });
const toastEl = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
let toastTimer = null;

const ctx = {
  get state() { return state; },
  ui,
  today: () => todayLocal(),
  get signedInAs() { return session().signedIn ? session().email : ''; },
  // The signed-in person is always themselves (matched by email). Nobody impersonates anyone.
  realActor: () => ctx.actor(),
  actor: () => (ctx.signedInAs ? state.people.find((p) => p.email === ctx.signedInAs) || null : state.people.find((p) => p.id === ui.actor) || null),
  // Whose time is on screen: me, or someone I may see (admin: anyone, leader: their team). Edits are still recorded as me.
  subject: () => {
    const me = ctx.actor();
    if (!me) return null;
    const v = ui.viewAs && ui.viewAs !== me.id && canSee(state, me, ui.viewAs) && state.people.find((p) => p.id === ui.viewAs);
    return v || me;
  },
  actorId: () => (ctx.actor() ? ctx.actor().id : ui.actor),
  derive: (e) => deriveEntry(state, e),
  minutes: (e) => entryMinutes(e),
  save: () => { save(state); },
  commit() {
    state.stoppedDraft = ui.draft && ui.draft.source === 'timer' ? ui.draft : null; save(state); render(); },
  rerender: () => render(),
  onSignedIn(email) { const p = state.people.find((x) => x.email === email); if (p) { ui.actor = p.id; ui.draft = null; ui.editing = null; } ui.viewAs = ''; toastMsg(`Signed in as ${email}.`); render(); },
  onSignedOut() { ui.viewAs = ''; render(); },
  go(route) { ui.route = route; location.hash = route; render(); },
  setActor(id) { ui.actor = id; localStorage.setItem(ACTOR_KEY, id); },
  replaceState(s) { state = s; ui.draft = null; ui.editing = null; ui.actor = (s.people[0] && s.people[0].id) || ''; localStorage.setItem(ACTOR_KEY, ui.actor); save(state); render(); },
  toast(text, bad = false) {
    toastEl.textContent = text; toastEl.className = `toast show${bad ? ' bad' : ''}`;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, 3500);
  },
};

const toastMsg = (t) => ctx.toast(t);

function unmatched() {
  return h('section', { class: 'card' }, h('h2', {}, 'Setting you up'), h('p', { class: 'muted' }, 'Checking the shared Sheet for your name. This takes a moment.'));
}

// Signed in with no person for this email: create their own (the first admin becomes the owner).
// With a linked Sheet, wait for the first sync so the Sheet's own person is not duplicated.
function ensureSelf() {
  const email = ctx.signedInAs;
  if (!email || ctx.actor()) return;
  if (state.sync && state.sync.sheetId && !['ok', 'error', 'expired'].includes(syncStatus.kind)) return;
  const r = ensureSelfRec(state, email, email);
  if (r.ok && r.created) { ui.actor = r.person.id; save(state); ctx.toast(`Welcome, ${r.person.name}. You are set up as ${r.person.role === 'admin' ? 'the owner (admin)' : 'a member'}. Change your name in Setup.`); }
}

function onboarding() {
  return h('section', { class: 'card' },
    h('h2', {}, 'Welcome'),
    h('p', {}, 'A time tracker for small software teams claiming the Irish R&D tax credit. Everything stays in this browser.'),
    googleNeeds(),
    h('p', { class: 'muted' }, 'Add yourself on the Setup tab to start, or load demo data to look around.'),
    h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => ctx.go('setup') }, 'Go to Setup'), h('button', { onClick: () => ctx.replaceState(demoState()) }, 'Load demo data')));
}

function render() {
  queueMicrotask(repaint);
  if (!ctx.signedInAs) {
    if (ui.actor && !ctx.actor()) ui.actor = '';
    if (!ui.actor && state.people[0]) ctx.setActor(state.people[0].id);
  }
  ensureSelf();
  const actor = ctx.actor();
  const subject = ctx.subject();
  const email = ctx.signedInAs;
  const picker = h('select', { 'aria-label': 'Acting as', onChange: (ev) => { ctx.setActor(ev.target.value); ui.draft = null; ui.editing = null; render(); } },
    state.people.map((p) => h('option', { value: p.id, selected: p.id === ui.actor }, `${p.name}`)));
  const me = ctx.actor();
  const viewPicker = h('select', { 'aria-label': 'Showing', onChange: (ev) => { ui.viewAs = ev.target.value === (me && me.id) ? '' : ev.target.value; ui.draft = null; ui.editing = null; ui.quick = null; render(); } },
    visiblePeople(state, me).slice().sort((x, y) => (y.id === me.id) - (x.id === me.id)).map((p) => h('option', { value: p.id, selected: p.id === (subject && subject.id) }, p.name)));
  const views = { time: timeView, timesheet: timesheetView, items: itemsView, review: reviewView, report: reportView, setup: setupView, data: dataView };
  const needsActor = ['time', 'timesheet', 'items', 'review'].includes(ui.route);
  let body;
  try { body = needsActor && !actor ? (email ? unmatched() : onboarding()) : views[ui.route](ctx); }
  catch (err) { console.error(err); body = h('p', { class: 'err-text' }, `Something went wrong: ${err.message}`); }
  if (subject && actor && subject.id !== actor.id && ['time', 'timesheet'].includes(ui.route) && body && body.prepend) body.prepend(h('section', { class: 'card notice' }, h('p', {}, `Showing ${subject.name}'s time. Changes you make are recorded under your name (${actor.name}).`), h('div', { class: 'row actions' }, h('button', { onClick: () => { ui.viewAs = ''; render(); } }, 'Back to my time'))));
  const pendingCount = state.items.filter((i) => i.proposal).length + state.periods.filter((p) => p.status === 'submitted').length;
  const badge = (k) => (k === 'review' && pendingCount ? h('span', { class: 'dot' }, String(pendingCount)) : null);
  const tabBtn = (k, l, ic, cls = '') => h('button', { class: `${cls}${k === ui.route ? ' active' : ''}`, 'aria-current': k === ui.route ? 'page' : null, onClick: () => { ui.more = false; ctx.go(k); } }, h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('span', { class: 'tl' }, l), badge(k));
  const primary = TABS.filter(([k]) => !MORE.includes(k));
  const moreActive = MORE.includes(ui.route);
  const side = h('nav', { class: 'side', 'aria-label': 'Main' }, h('div', { class: 'brand' }, 'rd-timesheets'), TABS.map(([k, l, ic]) => tabBtn(k, l, ic)));
  const bottom = h('nav', { class: 'bottom', 'aria-label': 'Main' }, primary.map(([k, l, ic]) => tabBtn(k, l, ic)),
    h('button', { class: moreActive || ui.more ? 'active' : '', onClick: () => { ui.more = !ui.more; render(); } }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '⋯'), h('span', { class: 'tl' }, 'More')));
  const closeMore = () => { ui.more = false; render(); };
  const moreRow = ([k, l, ic]) => h('button', { class: `morerow${k === ui.route ? ' active' : ''}`, 'aria-current': k === ui.route ? 'page' : null, onClick: () => { ui.more = false; ctx.go(k); } }, h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('span', { class: 'tl' }, l));
  const dismissReconnect = () => { ui.reconnect = false; render(); };
  const reconnectSheet = ui.reconnect ? h('div', { class: 'sheet-wrap', onClick: (ev) => { if (ev.target === ev.currentTarget) dismissReconnect(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Reconnect to Google' }, h('div', { class: 'card' },
      h('h3', {}, 'Your Google session expired'),
      h('p', {}, 'Reconnect to keep syncing? Your changes are safe on this device either way, and the app works offline until you do.'),
      h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => { ui.reconnect = false; render(); reconnect(ctx); } }, 'Reconnect'), h('button', { onClick: dismissReconnect }, 'Not now'))))) : null;
  const moreMenu = ui.more ? h('div', { class: 'sheet-wrap moresheet', onClick: (ev) => { if (ev.target === ev.currentTarget) closeMore(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'More' },
      h('div', { class: 'moresheet-rows' }, TABS.filter(([k]) => MORE.includes(k)).map(moreRow)),
      h('button', { class: 'morecancel', onClick: closeMore }, 'Cancel'))) : null;
  const title = (TABS.find(([k]) => k === ui.route) || [])[1] || '';
  app.replaceChildren(
    side,
    h('div', { class: 'content' },
      h('header', { class: 'top' }, h('h1', {}, ui.route === 'time' ? 'Time tracker' : title), syncEl,
        email ? (me && visiblePeople(state, me).length > 1 ? h('label', { class: 'who' }, h('span', { class: 'sr' }, 'Showing'), viewPicker, h('span', { class: 'role' }, actor.team ? `${actor.role} · ${actor.team}` : actor.role)) : h('div', { class: 'who' }, h('span', { class: 'signed', title: email }, actor ? actor.name : email), actor ? h('span', { class: 'role' }, actor.team ? `${actor.role} · ${actor.team}` : actor.role) : null)) : state.people.length ? h('label', { class: 'who' }, h('span', { class: 'sr' }, 'Acting as'), picker, actor ? h('span', { class: 'role' }, actor.team ? `${actor.role} · ${actor.team}` : actor.role) : null) : null),
      h('main', {}, body)),
    bottom, moreMenu || '', reconnectSheet || '', wizardView(ctx) || '', toastEl);
}

window.addEventListener('hashchange', () => { const r = location.hash.slice(1); if (TABS.some(([k]) => k === r) && r !== ui.route) { ui.route = r; render(); } });
if (shouldOpenWizard(state, getCompletion())) setWizardOpen({ rerender() {} }, true);
startAutoSync(ctx);
window.__rdts = { ctx, getState: () => state }; // handy for debugging and tests
render();
