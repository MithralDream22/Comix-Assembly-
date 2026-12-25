// App-wide settings (theme etc.) and a tiny event bus.
import { lsGet, lsSet } from './util.js';

export const state = {
  settings: Object.assign({ followSystem: false, fixedId: 'midnight', darkId: 'midnight', lightId: 'lilac', snap: true, showNumbers: true, blockMiddlePaste: true,
    newComic: { size: 'comic', margin: 70, gutter: 70, gutterY: 70, linked: true, borderW: 6, cols: 0, rows: 0 } }, lsGet('comix.settings.v1', {})),
};
export function setSettings(patch) { Object.assign(state.settings, patch); lsSet('comix.settings.v1', state.settings); events.emit('settings', state.settings); }

const subs = new Map();
export const events = {
  on(ev, fn) { if (!subs.has(ev)) subs.set(ev, new Set()); subs.get(ev).add(fn); return () => subs.get(ev).delete(fn); },
  emit(ev, ...a) { subs.get(ev)?.forEach((fn) => fn(...a)); },
};
