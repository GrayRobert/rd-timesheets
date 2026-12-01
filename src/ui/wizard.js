import { h, field } from './dom.js';
import { signIn, session, getClientId, setClientId, isValidClientId, usingCustomClientId } from '../auth.js';
import { addPerson, claimPerson } from '../store.js';
import { activeSteps, loadPrefs, savePrefs, SYNC_CHOICES, setCompletion } from '../setupflow.js';
import { syncCore, status } from '../autosync.js';
import { readTables, tablesToRecords, looksLikeTracker } from '../sheets.js';
import { pickSheet, getApiKey, setApiKey } from '../picker.js';

const wz = { open: false, i: 0, mode: '', msg: '', err: false, busy: false };

export function setWizardOpen(ctx, open) { wz.open = open; if (open) { wz.i = 0; wz.mode = ''; wz.msg = ''; } ctx.rerender(); }
export const wizardOpen = () => wz.open;

function finishWizard(ctx, how) { setCompletion(how); wz.open = false; ctx.rerender(); }

// Run an async step action with a busy state and a readable error. Never blocks anything outside the wizard.
async function run(ctx, label, fn) {
  wz.busy = true; wz.err = false; wz.msg = label; ctx.rerender();
  try { const m = await fn(); wz.msg = m || ''; } catch (e) { wz.err = true; wz.msg = e.message; }
  wz.busy = false; ctx.rerender();
}

// Optional: self-hosters can use their own Google OAuth client. Stored on this device only, never committed.
function advancedClient(ctx) {
  const inp = h('input', { type: 'text', value: usingCustomClientId() ? getClientId() : '', placeholder: 'Leave empty to use the built-in client ID', autocapitalize: 'off', spellcheck: 'false' });
  return h('details', { class: 'explain' }, h('summary', {}, 'Advanced: use my own Google client ID'),
    h('p', { class: 'muted' }, 'Only for self-hosted copies of this app. It must be a Web application client whose authorized origin is this site. It is saved on this device only.'),
    field('OAuth client ID', inp),
    h('div', { class: 'row actions' }, h('button', { class: 'small', onClick: () => { const v = inp.value.trim(); if (v && !isValidClientId(v)) { wz.err = true; wz.msg = 'That does not look like a client ID (ends .apps.googleusercontent.com).'; } else { setClientId(v); wz.err = false; wz.msg = v ? 'Custom client ID saved on this device.' : 'Using the built-in client ID.'; } ctx.rerender(); } }, 'Save'),
      usingCustomClientId() ? h('button', { class: 'small', onClick: () => { setClientId(''); wz.err = false; wz.msg = 'Back to the built-in client ID.'; ctx.rerender(); } }, 'Reset to default') : null));
}

// ---- step renderers. Each gets ctx and returns { body, done } ----
const RENDER = {
  signin(ctx) {
    const email = ctx.signedInAs;
    if (email) return { done: true, body: [h('p', {}, `Signed in as ${email}.`), h('p', { class: 'muted' }, 'Your sign-in ties your role to your Google email. The token stays in memory only.')] };
    return { done: false, body: [
      h('p', {}, 'Sign in with Google to sync your team\'s time to a Google Sheet and to get a real role.'),
      h('p', { class: 'muted' }, 'You will be asked for permission to create and edit Sheets this app creates or that you pick, and to see your email. Nothing else.'),
      h('button', { class: 'primary big', disabled: wz.busy, onClick: () => run(ctx, 'Opening Google...', async () => { const e = await signIn(); ctx.onSignedIn(e); return `Signed in as ${e}.`; }) }, 'Sign in with Google'), advancedClient(ctx)] };
  },

  mode(ctx) {
    const pick = (m) => { wz.mode = m; wz.i += 1; wz.msg = ''; ctx.rerender(); };
    return { done: !!wz.mode, body: [
      h('p', {}, 'Are you starting a tracker for your team, or joining one that someone already set up?'),
      h('button', { class: `choice${wz.mode === 'new' ? ' on' : ''}`, onClick: () => pick('new') }, h('strong', {}, 'New tracker'), h('span', {}, 'You are the owner. You become the first reviewer and create the Google Sheet.')),
      h('button', { class: `choice${wz.mode === 'join' ? ' on' : ''}`, onClick: () => pick('join') }, h('strong', {}, 'Join existing tracker'), h('span', {}, 'Someone on your team already created one.')),
      h('div', { class: 'explain' }, h('strong', {}, 'How joining works'),
        h('ol', {}, h('li', {}, 'The owner opens the tracker Sheet in Google Drive, taps Share, and adds your Google email as an Editor.'), h('li', {}, 'The owner adds your email to the team on the Setup tab so your role works.'), h('li', {}, 'Here you pick that Sheet from the list. That is the only step you do.')))] };
  },

  owner(ctx) {
    const email = ctx.signedInAs; const { state } = ctx;
    if (ctx.actor()) return { done: true, body: [h('p', {}, `You are set up as ${ctx.actor().name} (${ctx.actor().role}).`)] };
    const claimable = state.people.filter((p) => !p.email);
    if (!state.people.length) {
      const name = h('input', { type: 'text', value: (email || '').split('@')[0], 'aria-label': 'Your name' });
      return { done: false, body: [h('p', {}, 'You will be the first reviewer and owner of this tracker. Confirm your name.'), field('Your name', name),
        h('button', { class: 'primary big', onClick: () => { const r = addPerson(ctx.state, { name: name.value, role: 'reviewer', email }, 'wizard'); if (r.ok) { ctx.setActor(r.person.id); ctx.commit(); } else { wz.err = true; wz.msg = r.issues[0].msg; ctx.rerender(); } } }, 'Make me the owner')] };
    }
    return { done: false, body: [h('p', {}, 'This device already has people. Claim the one that is you. You become the reviewer.'),
      h('div', { class: 'row actions' }, claimable.map((p) => h('button', { class: 'primary', onClick: () => { const r = claimPerson(ctx.state, p.id, email); if (r.ok) { ctx.setActor(p.id); ctx.commit(); } else { wz.err = true; wz.msg = r.issues[0].msg; ctx.rerender(); } } }, `I am ${p.name}`)))] };
  },

  sheet(ctx) {
    const sy = ctx.state.sync;
    if (sy && sy.sheetId) return { done: true, body: [h('p', {}, `Sheet created and synced (revision ${sy.rev}).`), sy.url ? h('a', { class: 'btnlink', href: sy.url, target: '_blank', rel: 'noopener' }, 'Open the Sheet') : null,
      h('p', { class: 'muted' }, 'To add teammates, share this Sheet with them in Google Drive as Editors.')] };
    return { done: false, body: [h('p', {}, 'Create the tracker Sheet in your Google Drive and upload what is here. This takes a few seconds.'),
      h('button', { class: 'primary big', disabled: wz.busy, onClick: () => run(ctx, 'Creating the Sheet and syncing...', async () => { const r = await syncCore(ctx, { create: true }); status.lastAt = Date.now(); return r.text; }) }, 'Create Sheet and sync')] };
  },

  prefs(ctx) {
    const p = loadPrefs();
    const on = h('input', { type: 'checkbox', checked: p.autoSync, onChange: (ev) => { savePrefs({ ...loadPrefs(), autoSync: ev.target.checked }); } });
    const sel = h('select', { onChange: (ev) => savePrefs({ ...loadPrefs(), syncMinutes: Number(ev.target.value) }) }, SYNC_CHOICES.map((m) => h('option', { value: m, selected: m === p.syncMinutes }, `Every ${m} minutes`)));
    return { done: true, body: [h('p', {}, 'Auto-sync keeps this device and the Sheet in step. It runs quietly in the background and never pauses what you are doing.'),
      h('label', { class: 'check' }, on, h('span', {}, 'Sync automatically')), field('How often', sel),
      h('p', { class: 'muted' }, 'You can change this later. If your Google sign-in expires, a small Sync button at the top asks you to reconnect.')] };
  },

  pick(ctx) {
    const sy = ctx.state.sync;
    if (sy && sy.sheetId) return { done: true, body: [h('p', {}, 'Joined. Your device is now synced with the shared Sheet.'), sy.url ? h('a', { class: 'btnlink', href: sy.url, target: '_blank', rel: 'noopener' }, 'Open the Sheet') : null,
      !ctx.actor() ? h('p', { class: 'muted' }, 'Your email is not on the team list yet. Ask the owner to add it on the Setup tab, then reopen the app.') : null] };
    const key = h('input', { type: 'text', placeholder: 'AIza...', value: getApiKey(), autocapitalize: 'off', spellcheck: 'false' });
    const go = () => run(ctx, 'Opening your Drive...', async () => {
      if (key.value && key.value !== getApiKey()) setApiKey(key.value);
      const tok = session().token; if (!tok) throw new Error('Sign in with Google first.');
      const f = await pickSheet(tok);
      wz.msg = 'Reading the Sheet...';
      const t = await readTables(tok, f.id);
      if (!looksLikeTracker(t)) throw new Error('That Sheet is not an rd-timesheets tracker. Pick the one the owner shared.');
      const rec = tablesToRecords(t);
      if (rec.settings) ctx.state.settings = { ...ctx.state.settings, ...rec.settings };
      ctx.state.sync = { sheetId: f.id, url: f.url, rev: 0, at: '' };
      const r = await syncCore(ctx); status.lastAt = Date.now();
      const me = ctx.state.people.find((p) => p.email === ctx.signedInAs); if (me) ctx.setActor(me.id);
      ctx.save();
      return r.text;
    });
    return { done: false, body: [h('p', {}, 'Pick the Sheet the owner shared with you. Only that Sheet is opened.'),
      h('button', { class: 'primary big', disabled: wz.busy, onClick: go }, 'Choose the shared Sheet'),
      getApiKey() ? null : h('div', { class: 'explain' }, h('p', { class: 'muted' }, 'The file picker needs a Google API key for this app (Google Cloud Console > APIs and services > Credentials > Create credentials > API key, restricted to the Picker API and to https://grayrobert.github.io/*). The owner can paste it here once.'), field('API key', key))] };
  },

  finish(ctx) {
    const joined = wz.mode === 'join';
    return { done: true, final: true, body: [h('p', {}, joined ? 'You are connected to the shared tracker.' : 'Your tracker is ready.'),
      h('p', { class: 'muted' }, joined ? 'Time you record syncs with the team Sheet.' : 'Add projects on the Setup tab, then start tracking. Share the Sheet with teammates so they can join.'),
      h('button', { class: 'primary big', onClick: () => finishWizard(ctx, 'done') }, 'Open the app')] };
  },
};

export function wizardView(ctx) {
  if (!wz.open) return null;
  const steps = activeSteps(wz.mode);
  if (wz.i >= steps.length) wz.i = steps.length - 1;
  const step = steps[wz.i];
  const { body, done, final } = RENDER[step.id](ctx);
  const dots = h('ol', { class: 'wsteps', 'aria-label': 'Progress' }, steps.map((s, k) => h('li', { class: `${k === wz.i ? 'cur' : ''}${k < wz.i ? ' past' : ''}`, 'aria-current': k === wz.i ? 'step' : null }, h('span', { class: 'wdot' }, k < wz.i ? '✓' : String(k + 1)), h('span', { class: 'wl' }, s.title))));
  const msg = wz.msg ? h('p', { class: `wmsg${wz.err ? ' err-text' : ' muted'}`, role: wz.err ? 'alert' : 'status' }, wz.busy ? h('span', { class: 'spin', 'aria-hidden': 'true' }) : null, wz.msg) : null;
  const nav = final ? null : h('div', { class: 'row between wnav' },
    h('button', { disabled: wz.i === 0 || wz.busy, onClick: () => { wz.i = Math.max(0, wz.i - 1); wz.msg = ''; ctx.rerender(); } }, 'Back'),
    h('button', { class: 'primary', disabled: !done || wz.busy, onClick: () => { wz.i += 1; wz.msg = ''; ctx.rerender(); } }, 'Next'));
  return h('div', { class: 'wizard', role: 'dialog', 'aria-label': 'Setup wizard' },
    h('div', { class: 'wrap' },
      h('div', { class: 'row between' }, h('h2', {}, 'Set up rd-timesheets'), h('button', { class: 'ghost', onClick: () => finishWizard(ctx, 'skipped') }, 'Just view the app')),
      dots,
      h('section', { class: 'card' }, h('h3', {}, steps[wz.i].id === 'finish' ? 'All done' : `Step ${wz.i + 1}: ${step.title}`), ...body, msg),
      nav));
}
