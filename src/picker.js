import { getClientId } from './auth.js';
// Google Picker: lets a teammate choose the owner's shared Sheet. A file picked this way falls under drive.file.
// Needs an API key (restricted to this site and the Picker API) and the Picker API enabled in the same Cloud project.
const KEY_STORE = 'rdts.pickerKey';
const DEFAULT_API_KEY = 'AIzaSyBWS6A54zWm4YdDqiZTDpljl_ci53qP-9I'; // public browser key, restricted to this site and the Picker API

export const getApiKey = () => localStorage.getItem(KEY_STORE) || DEFAULT_API_KEY;
export const defaultApiKey = () => DEFAULT_API_KEY;
export const usingCustomApiKey = () => !!localStorage.getItem(KEY_STORE);
export const isValidApiKey = (v) => /^AIza[0-9A-Za-z_-]{30,60}$/.test((v || '').trim());
export const setApiKey = (v) => { const t = (v || '').trim(); if (!t || t === DEFAULT_API_KEY) localStorage.removeItem(KEY_STORE); else localStorage.setItem(KEY_STORE, t); };
// The Cloud project number is the digits before the dash in the OAuth client ID, so it follows the client in use.
export const appIdFromClientId = (cid) => ((cid || '').match(/^(\d+)-/) || [])[1] || '';

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = res; s.onerror = () => rej(new Error('Could not load the Google file picker. Check your connection or ad blocker.')); document.head.append(s); });
}

export async function pickSheet(token) {
  const key = getApiKey();
  if (!key) throw new Error('The file picker needs a Google API key. Add one below.');
  if (!(globalThis.gapi && gapi.load)) await loadScript('https://apis.google.com/js/api.js');
  await new Promise((res) => gapi.load('picker', res));
  return new Promise((resolve, reject) => {
    const view = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setIncludeFolders(false).setSelectFolderEnabled(false);
    const picker = new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(key).setAppId(appIdFromClientId(getClientId()))
      .setTitle('Pick the shared tracker Sheet')
      .setCallback((d) => {
        if (d.action === google.picker.Action.PICKED) { const f = d.docs[0]; resolve({ id: f.id, url: f.url, name: f.name }); }
        else if (d.action === google.picker.Action.CANCEL) reject(new Error('No Sheet picked.'));
      }).build();
    picker.setVisible(true);
  });
}
