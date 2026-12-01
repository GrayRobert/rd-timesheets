// Google Picker: lets a teammate choose the owner's shared Sheet. A file picked this way falls under drive.file.
// Needs an API key (restricted to this site and the Picker API) and the Picker API enabled in the same Cloud project.
const KEY_STORE = 'rdts.pickerKey';
const DEFAULT_API_KEY = 'AIzaSyBWS6A54zWm4YdDqiZTDpljl_ci53qP-9I'; // public browser key, restricted to this site and the Picker API
const APP_ID = '704900007464'; // Cloud project number (first part of the client ID)

export const getApiKey = () => localStorage.getItem(KEY_STORE) || DEFAULT_API_KEY;
export const setApiKey = (v) => localStorage.setItem(KEY_STORE, (v || '').trim());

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
    const picker = new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(key).setAppId(APP_ID)
      .setTitle('Pick the shared tracker Sheet')
      .setCallback((d) => {
        if (d.action === google.picker.Action.PICKED) { const f = d.docs[0]; resolve({ id: f.id, url: f.url, name: f.name }); }
        else if (d.action === google.picker.Action.CANCEL) reject(new Error('No Sheet picked.'));
      }).build();
    picker.setVisible(true);
  });
}
