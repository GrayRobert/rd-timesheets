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
import { demoState } from './demo.js';
import { initSheetDrag } from './ui/sheetdrag.js';

const ACTOR_KEY = 'rdts.actor';
const TABS = [['time', 'Timer', '◷'], ['timesheet', 'Timesheet', '▦'], ['items', 'Items', '◈'], ['review', 'Review', '✓'], ['setup', 'Setup', '⚙'], ['data', 'Data', '⇅']];
const MORE = ['setup', 'data'];

let state = load();
const ui = { route: (location.hash || '#time').slice(1), date: todayLocal(), month: monthOf(todayLocal()), actor: localStorage.getItem(ACTOR_KEY) || '', draft: null, draftNote: '', editing: null, manual: false, more: false, quick: null };
if (state.stoppedDraft) { ui.draft = state.stoppedDraft; ui.date = state.stoppedDraft.date; ui.draftNote = 'You have a stopped timer to save. Check the times, then save.'; }
if (!TABS.some(([k]) => k === ui.route)) ui.route = 'time';

const app = document.getElementById('app');
initSheetDrag();
const toastEl = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
let toastTimer = null;

const ctx = {
  get state() { return state; },
  ui,
  today: () => todayLocal(),
  actor: () => state.people.find((p) => p.id === ui.actor) || null,
  actorId: () => ui.actor,
  derive: (e) => deriveEntry(state, e),
  minutes: (e) => entryMinutes(e),
  save: () => { save(state); },
  commit() { state.stoppedDraft = ui.draft && ui.draft.source === 'timer' ? ui.draft : null; save(state); render(); },
  rerender: () => render(),
  go(route) { ui.route = route; location.hash = route; render(); },
  setActor(id) { ui.actor = id; localStorage.setItem(ACTOR_KEY, id); },
  replaceState(s) { state = s; ui.draft = null; ui.editing = null; ui.actor = (s.people[0] && s.people[0].id) || ''; localStorage.setItem(ACTOR_KEY, ui.actor); save(state); render(); },
  toast(text, bad = false) {
    toastEl.textContent = text; toastEl.className = `toast show${bad ? ' bad' : ''}`;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, 3500);
  },
};

function onboarding() {
  return h('section', { class: 'card' },
    h('h2', {}, 'Welcome'),
    h('p', {}, 'A time tracker for small software teams claiming the Irish R&D tax credit. Everything stays in this browser.'),
    h('p', { class: 'muted' }, 'Add yourself on the Setup tab to start, or load demo data to look around.'),
    h('div', { class: 'row actions' }, h('button', { class: 'primary', onClick: () => ctx.go('setup') }, 'Go to Setup'), h('button', { onClick: () => ctx.replaceState(demoState()) }, 'Load demo data')));
}

function render() {
  if (ui.actor && !ctx.actor()) ui.actor = '';
  if (!ui.actor && state.people[0]) ctx.setActor(state.people[0].id);
  const actor = ctx.actor();
  const picker = h('select', { 'aria-label': 'Acting as', onChange: (ev) => { ctx.setActor(ev.target.value); ui.draft = null; ui.editing = null; render(); } },
    state.people.map((p) => h('option', { value: p.id, selected: p.id === ui.actor }, `${p.name}`)));
  const views = { time: timeView, timesheet: timesheetView, items: itemsView, review: reviewView, setup: setupView, data: dataView };
  const needsActor = ['time', 'timesheet', 'items', 'review'].includes(ui.route);
  let body;
  try { body = needsActor && !actor ? onboarding() : views[ui.route](ctx); } catch (err) { console.error(err); body = h('p', { class: 'err-text' }, `Something went wrong: ${err.message}`); }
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
  const moreMenu = ui.more ? h('div', { class: 'sheet-wrap moresheet', onClick: (ev) => { if (ev.target === ev.currentTarget) closeMore(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'More' },
      h('div', { class: 'moresheet-rows' }, TABS.filter(([k]) => MORE.includes(k)).map(moreRow)),
      h('button', { class: 'morecancel', onClick: closeMore }, 'Cancel'))) : null;
  const title = (TABS.find(([k]) => k === ui.route) || [])[1] || '';
  app.replaceChildren(
    side,
    h('div', { class: 'content' },
      h('header', { class: 'top' }, h('h1', {}, ui.route === 'time' ? 'Time tracker' : title),
        state.people.length ? h('label', { class: 'who' }, h('span', { class: 'sr' }, 'Acting as'), picker, actor ? h('span', { class: 'role' }, actor.role) : null) : null),
      h('main', {}, body)),
    bottom, moreMenu || '', toastEl);
}

window.addEventListener('hashchange', () => { const r = location.hash.slice(1); if (TABS.some(([k]) => k === r) && r !== ui.route) { ui.route = r; render(); } });
window.__rdts = { ctx, getState: () => state }; // handy for debugging and tests
render();
