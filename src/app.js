import { createStore, addItem, addEntry, resultFor } from './model.js';
import { validateItem, validateEntry } from './validate.js';

const store = createStore();
const $ = (id) => document.getElementById(id);
const errorsEl = $('errors');

function render() {
  $('items').innerHTML = '';
  $('entry-item').innerHTML = '';
  for (const i of store.items) {
    const li = document.createElement('li');
    li.textContent = `${i.key}: ${i.title} [${i.status}]`;
    $('items').append(li);
    $('entry-item').append(new Option(`${i.key}: ${i.title}`, i.key));
  }
  const body = document.querySelector('#entries tbody');
  body.innerHTML = '';
  for (const e of store.entries) {
    const tr = document.createElement('tr');
    for (const v of [e.date, e.itemKey, e.hours, resultFor(store, e)]) {
      const td = document.createElement('td');
      td.textContent = v;
      tr.append(td);
    }
    body.append(tr);
  }
}

$('item-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const item = Object.fromEntries(new FormData(ev.target));
  const errors = validateItem(store, item);
  errorsEl.textContent = errors.join(' ');
  if (!errors.length) { addItem(store, item); ev.target.reset(); render(); }
});

$('entry-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const entry = Object.fromEntries(new FormData(ev.target));
  const errors = validateEntry(store, entry);
  errorsEl.textContent = errors.join(' ');
  if (!errors.length) { addEntry(store, entry); ev.target.reset(); render(); }
});

render();
