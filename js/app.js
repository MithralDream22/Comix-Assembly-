// Shared app context: the open project, saving, navigation.
import { saveProject } from './store.js';
import { debounce, toast } from './util.js';
import { events } from './state.js';

export const app = {
  project: null,
  view: 'home',
  pageId: null,
  mode: 'plan',
  dirty: false,
  /** Ask for a save soon (coalesces bursts of edits). */
  save: null,
  go: null, // set by main.js
};

let saving = Promise.resolve();
const doSave = async () => {
  const p = app.project;
  if (!p) return;
  app.dirty = false;
  saving = saving.then(() => saveProject(p)).catch((e) => { console.error(e); toast('Could not save: ' + e.message, 5000); app.dirty = true; });
  await saving;
  events.emit('saved');
};
const later = debounce(doSave, 700);
app.save = () => { app.dirty = true; later(); };
app.saveNow = async () => { if (app.dirty) later.flush(); await saving; };
addEventListener('beforeunload', () => { if (app.dirty) later.flush(); });

window.desktop?.onFlush?.(async () => { try { await app.saveNow(); } finally { window.desktop.flushed(); } });
