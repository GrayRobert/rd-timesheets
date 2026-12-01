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
import { addPerson, claimPerson, claimCandidates, actorHasEntries, reassignEmail, visiblePeople, canSee, renamePerson, suggestName } from './store.js';
import { wizardView, setWizardOpen, wizardOpen } from './ui/wizard.js';
import { googleNeeds } from './ui/selfhost.js';
import { shouldOpenWizard, getCompletion } from './setupflow.js';
import { startAutoSync, onStatus, status as syncStatus, reconnect, syncQuiet, isDirty, repaint } from './autosync.js';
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
  if (ui.askedReconnect || ui.reconnect || !(state.sync && state.sync.sheetId)) return;
  if (wizardOpen() || ui.draft || ui.editing || ui.more || ui.quick || ui.manual) return;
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
  // The signed-in person (by email). A signed-in admin may view as anyone, a leader as their team (ui.viewAs, this tab only).
  realActor: () => (ctx.signedInAs ? state.people.find((p) => p.email === ctx.signedInAs) || null : null),
  actor: () => {
    if (!ctx.signedInAs) return state.people.find((p) => p.id === ui.actor) || null;
    const me = ctx.realActor();
    const v = me && ui.viewAs && canSee(state, me, ui.viewAs) && state.people.find((p) => p.id === ui.viewAs);
    return v || me;
  },
  actorId: () => ui.actor,
  derive: (e) => deriveEntry(state, e),
  minutes: (e) => entryMinutes(e),
  // Viewing as someone else is read only: any change is dropped (state reloaded from the last save) so nothing is recorded under their name.
  viewingOther: () => !!(ctx.signedInAs && ctx.realActor() && ctx.actor() && ctx.actor().id !== ctx.realActor().id),
  revertIfViewing() { if (!ctx.viewingOther()) return false; state = load(); ctx.toast(`Read only while viewing as ${ctx.actor() ? ctx.actor().name : 'someone else'}. Switch back to yourself to make changes.`, true); render(); return true; },
  save: () => { save(state); },
  commit() {
    if (ctx.revertIfViewing()) return; state.stoppedDraft = ui.draft && ui.draft.source === 'timer' ? ui.draft : null; save(state); render(); },
  rerender: () => render(),
  onSignedIn(email) { const p = state.people.find((x) => x.email === email); if (p) { ui.actor = p.id; ui.draft = null; ui.editing = null; } ui.askedClaim = false; ui.viewAs = ''; toastMsg(`Signed in as ${email}.`); render(); },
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

function unmatched(email) {
  const first = !state.people.length;
  const noReviewer = !state.people.some((p) => p.role === 'admin' && p.email);
  const claimable = noReviewer ? state.people.filter((p) => !p.email) : [];
  return h('section', { class: 'card' }, h('h2', {}, 'Signed in'),
    h('p', {}, `You are signed in as ${email}, which is not on the team list yet.`),
    first ? h('p', { class: 'muted' }, 'Nobody is set up yet. You can add yourself as the first admin (owner).') : h('p', { class: 'muted' }, 'Ask an admin to add your email on the Setup tab. Until then you cannot record time or review.'),
    first ? h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => { const r = addPerson(state, { name: email.split('@')[0], role: 'admin', email }, 'setup'); if (r.ok) { ctx.setActor(r.person.id); ctx.commit(); } } }, 'Add me as reviewer')) : null,
    claimable.length ? h('div', {}, h('p', { class: 'muted' }, noReviewer ? 'There is no admin with an email yet, so you can claim a person from the list. Claiming makes that person the admin (owner) and links it to your Google email.' : 'You can claim a person that has no email yet.'),
      h('div', { class: 'row actions' }, claimable.map((p) => h('button', { class: 'primary', onClick: () => { const r = claimPerson(state, p.id, email); if (r.ok) { ctx.setActor(p.id); ui.rename = p.id; ctx.commit(); ctx.toast(`Linked ${email} to ${p.name}.`); } else ctx.toast(r.issues[0].msg, true); } }, `I am ${p.name}`)))) : null);
}

// Signed in as a person with no entries while the entries sit under someone with no email: ask, never switch silently.
function claimInfo() {
  const a = ctx.signedInAs && ctx.realActor();
  if (!a || actorHasEntries(state, a.id)) return null;
  const cands = claimCandidates(state, a.id);
  return cands.length ? { actor: a, cands } : null;
}
function claimSheet() {
  const ci = claimInfo();
  if (!ci || !ui.claim) return null;
  const close = () => { ui.claim = false; ui.askedClaim = true; render(); };
  return h('div', { class: 'sheet-wrap', onClick: (ev) => { if (ev.target === ev.currentTarget) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Which person are you' }, h('div', { class: 'card' },
      h('h3', {}, 'Which person are you?'),
      h('p', {}, `You are signed in as ${ci.actor.name}, who has no time entries. The entries on this tracker belong to ${ci.cands.map((p) => p.name).join(', ')}.`),
      h('p', { class: 'muted' }, 'If one of them is you, link your email to them. Nothing is deleted, and your entries stay as they are.'),
      h('div', { class: 'row actions stack' }, ci.cands.map((p) => h('button', { class: 'primary', onClick: () => { const r = reassignEmail(state, ci.actor.id, p.id); if (r.ok) { ui.claim = false; ui.viewAs = ''; ctx.setActor(p.id); ui.draft = null; ui.editing = null; ui.rename = p.id; ctx.commit(); ctx.toast(`Linked ${ctx.signedInAs} to ${p.name}.`); } else ctx.toast(r.issues[0].msg, true); } }, `Use ${p.name} as me`)),
        h('button', { onClick: close }, `Stay as ${ci.actor.name}`)))));
}
function renameSheet() {
  const p = ui.rename && state.people.find((x) => x.id === ui.rename);
  if (!p) return null;
  const input = h('input', { type: 'text', value: suggestName(p.name), 'aria-label': 'Your name' });
  const close = () => { ui.rename = ''; render(); };
  const save = () => { const r = renamePerson(state, p.id, input.value, ctx.realActor() || undefined, ctx.signedInAs || 'setup'); if (r.ok) { ui.rename = ''; ctx.commit(); ctx.toast(`Saved. You are ${r.person.name}.`); } else ctx.toast(r.issues[0].msg, true); };
  return h('div', { class: 'sheet-wrap', onClick: (ev) => { if (ev.target === ev.currentTarget) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'What should we call you' }, h('div', { class: 'card' },
      h('h3', {}, 'What should we call you?'),
      h('p', {}, `Your entries were recorded under "${p.name}". Type your own name so the header and reports show you. Your entries stay as they are.`),
      input,
      h('div', { class: 'row actions stack' }, h('button', { class: 'primary', onClick: save }, 'Save name'), h('button', { onClick: close }, `Keep "${p.name}"`)))));
}
function claimNote() {
  const ci = claimInfo();
  if (!ci) return null;
  return h('section', { class: 'card notice' }, h('p', {}, `You are signed in as ${ci.actor.name}, and ${ci.actor.name} has no entries. Entries exist under ${ci.cands.map((p) => p.name).join(', ')}.`),
    h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => { ui.claim = true; render(); } }, 'Which person am I?')));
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
  const actor = ctx.actor();
  const email = ctx.signedInAs;
  if (!ui.claim && !ui.askedClaim && claimInfo() && !wizardOpen() && !ui.draft && !ui.editing && !ui.more && !ui.manual) ui.claim = true;
  if (!email) ui.askedClaim = false;
  const picker = h('select', { 'aria-label': 'Acting as', onChange: (ev) => { ctx.setActor(ev.target.value); ui.draft = null; ui.editing = null; render(); } },
    state.people.map((p) => h('option', { value: p.id, selected: p.id === ui.actor }, `${p.name}`)));
  const me = ctx.realActor();
  const viewPicker = h('select', { 'aria-label': 'Viewing as', onChange: (ev) => { ui.viewAs = ev.target.value === (me && me.id) ? '' : ev.target.value; ui.draft = null; ui.editing = null; render(); } },
    visiblePeople(state, me).map((p) => h('option', { value: p.id, selected: p.id === (actor && actor.id) }, p.id === (me && me.id) ? `${p.name} (me)` : p.name)));
  const views = { time: timeView, timesheet: timesheetView, items: itemsView, review: reviewView, report: reportView, setup: setupView, data: dataView };
  const needsActor = ['time', 'timesheet', 'items', 'review'].includes(ui.route);
  let body;
  try { body = needsActor && !actor ? (email ? unmatched(email) : onboarding()) : views[ui.route](ctx); }
  catch (err) { console.error(err); body = h('p', { class: 'err-text' }, `Something went wrong: ${err.message}`); }
  if (ui.route === 'time' && actor && body && body.prepend) { const n = claimNote(); if (n) body.prepend(n); }
  if (ctx.viewingOther() && body && body.prepend) body.prepend(h('section', { class: 'card notice' }, h('p', {}, `Viewing ${actor.name}. This is read only.`), h('div', { class: 'row actions' }, h('button', { onClick: () => { ui.viewAs = ''; render(); } }, 'Back to me'))));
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
        email ? (me && visiblePeople(state, me).length > 1 ? h('label', { class: 'who' }, h('span', { class: 'sr' }, 'Viewing as'), viewPicker, actor ? h('span', { class: 'role' }, actor.team ? `${actor.role} · ${actor.team}` : actor.role) : null, claimInfo() ? h('button', { class: 'switchlink', type: 'button', onClick: (ev) => { ev.preventDefault(); ui.claim = true; render(); } }, 'Not me?') : null) : h('div', { class: 'who' }, h('span', { class: 'signed', title: email }, actor ? actor.name : email), actor ? h('span', { class: 'role' }, actor.team ? `${actor.role} · ${actor.team}` : actor.role) : null, claimInfo() ? h('button', { class: 'switchlink', onClick: () => { ui.claim = true; render(); } }, 'Not me?') : null)) : state.people.length ? h('label', { class: 'who' }, h('span', { class: 'sr' }, 'Acting as'), picker, actor ? h('span', { class: 'role' }, actor.team ? `${actor.role} · ${actor.team}` : actor.role) : null) : null),
      h('main', {}, body)),
    bottom, moreMenu || '', claimSheet() || '', renameSheet() || '', reconnectSheet || '', wizardView(ctx) || '', toastEl);
}

window.addEventListener('hashchange', () => { const r = location.hash.slice(1); if (TABS.some(([k]) => k === r) && r !== ui.route) { ui.route = r; render(); } });
if (shouldOpenWizard(state, getCompletion())) setWizardOpen({ rerender() {} }, true);
startAutoSync(ctx);
window.__rdts = { ctx, getState: () => state }; // handy for debugging and tests
render();
