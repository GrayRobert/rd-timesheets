import { h, field } from './dom.js';
import { getClientId, setClientId, isValidClientId, usingCustomClientId } from '../auth.js';
import { getApiKey, setApiKey, isValidApiKey, usingCustomApiKey } from '../picker.js';

// Self-hosting: a copy of this app on another origin needs its own Google Cloud client ID and Picker API key.
// Both are saved on this device only and never committed.
export function selfHostSection(ctx, { open = false, title = 'Self-hosting: use my own Google client ID and API key' } = {}) {
  const origin = location.origin;
  const cid = h('input', { type: 'text', value: usingCustomClientId() ? getClientId() : '', placeholder: 'Empty = built-in client ID', autocapitalize: 'off', spellcheck: 'false' });
  const key = h('input', { type: 'text', value: usingCustomApiKey() ? getApiKey() : '', placeholder: 'Empty = built-in API key', autocapitalize: 'off', spellcheck: 'false' });
  const msg = h('p', { class: 'issues muted', role: 'status' });
  const say = (t, bad) => { msg.className = 'issues ' + (bad ? 'err-text' : 'muted'); msg.textContent = t; };
  const status = () => `Client ID: ${usingCustomClientId() ? 'custom' : 'built-in'}. API key: ${usingCustomApiKey() ? 'custom' : 'built-in'}.`;
  const saveCid = () => { const v = cid.value.trim(); if (v && !isValidClientId(v)) return say('That is not a client ID. It looks like 123456789-abc.apps.googleusercontent.com.', true); setClientId(v); say('Client ID saved on this device. ' + status()); };
  const saveKey = () => { const v = key.value.trim(); if (v && !isValidApiKey(v)) return say('That is not an API key. It starts with AIza and has about 39 characters.', true); setApiKey(v); say('API key saved on this device. ' + status()); };
  const resetCid = () => { setClientId(''); cid.value = ''; say('Client ID reset to the built-in one. ' + status()); };
  const resetKey = () => { setApiKey(''); key.value = ''; say('API key reset to the built-in one. ' + status()); };
  const step = (t) => h('li', {}, t);
  const d = h('details', { class: 'explain' }, h('summary', {}, title),
    h('p', {}, h('b', {}, 'The built-in client ID and API key only work on grayrobert.github.io.'), ' If you host your own copy of this app, you must supply both. They are free and take about 10 minutes.'),
    h('ol', {},
      step('Open console.cloud.google.com and create a new project.'),
      h('li', {}, 'Go to APIs and services > OAuth consent screen. Choose External and fill the app name and your email. Then pick one:',
        h('div', { class: 'hint' }, 'A (recommended): leave it in Testing and add up to 100 test users by email. No Google review.'),
        h('div', { class: 'hint' }, 'B: publish to Production, which removes the test-user list. This app only asks for the non-sensitive drive.file scope and your email, so Google needs basic app verification (app name, privacy policy URL), not the longer sensitive-scope review. It can still take days.')),
      step(`Go to Credentials > Create credentials > OAuth client ID > Web application. Under Authorized JavaScript origins add ${origin} (the site only, no path). Copy the client ID.`),
      step('Go to APIs and services > Library, search for "Google Picker API" and click Enable. Also enable "Google Sheets API" and "Google Drive API".'),
      step(`Go to Credentials > Create credentials > API key. Open Edit: under API restrictions pick Google Picker API, and under Website restrictions add ${origin}/* . Copy the key.`),
      step('Paste both below and save. Do this once on each device.')),
    field('OAuth client ID', cid),
    h('div', { class: 'row actions' }, h('button', { class: 'small', onClick: saveCid }, 'Save client ID'), h('button', { class: 'small', onClick: resetCid }, 'Reset to default')),
    field('Picker API key', key),
    h('div', { class: 'row actions' }, h('button', { class: 'small', onClick: saveKey }, 'Save API key'), h('button', { class: 'small', onClick: resetKey }, 'Reset to default')),
    msg);
  if (open || usingCustomClientId() || usingCustomApiKey()) d.open = true;
  if (usingCustomClientId() || usingCustomApiKey()) say(status());
  return d;
}

// Plain statement of the Google dependency, shown before anyone starts setup.
export function googleNeeds() {
  return h('div', { class: 'explain' }, h('strong', {}, 'What this app needs from Google'),
    h('ul', {},
      h('li', {}, 'Any Google account. A normal Gmail works, and so does Google Workspace.'),
      h('li', {}, 'Your team data is saved in a Google Sheet in your Drive. That is how it is kept safe and shared between people.'),
      h('li', {}, 'A Google Cloud project with an OAuth client and a Picker API key. The copy on grayrobert.github.io has these built in. If you host your own copy you create your own, free, see Self-hosting below.'),
      h('li', {}, 'Without Google the app still works, on this device only.')));
}
