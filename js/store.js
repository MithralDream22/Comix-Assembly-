// Projects and their images. Desktop: a folder per project (via window.desktop). Web: IndexedDB.

import { uid, clone, blobToImage, debounce } from './util.js';
import { rectPts } from './geom.js';

const D = window.desktop || null;
export const isDesktop = !!D;

// ------------------------------------------------------------------ model

export const PAGE_SIZES = [
  ['comic', 'Comic page 2:3 — 1800 × 2700', 1800, 2700],
  ['comic-hd', 'Comic page 2:3, large — 2400 × 3600', 2400, 3600],
  ['manga', 'Manga page 1:√2 — 1748 × 2480', 1748, 2480],
  ['square', 'Square — 2400 × 2400', 2400, 2400],
  ['wide', 'Landscape 16:9 — 2560 × 1440', 2560, 1440],
  ['phone', 'Phone portrait 9:16 — 1440 × 2560', 1440, 2560],
];
/** Shot types for panel planning: [code shown on the page, name in the menu] */
export const SHOTS = [
  ['EST', 'Establishing'], ['EWS', 'Extreme wide'], ['WS', 'Wide'], ['FS', 'Full figure'], ['MWS', 'Medium wide'],
  ['MS', 'Medium'], ['MCU', 'Medium close-up'], ['CU', 'Close-up'], ['ECU', 'Extreme close-up'], ['INS', 'Insert / detail'],
  ['OTS', 'Over the shoulder'], ['POV', 'Point of view'], ['2S', 'Two-shot'], ['GRP', 'Group shot'],
  ['HIGH', "High angle / bird's-eye"], ['LOW', "Low angle / worm's-eye"], ['DUT', 'Dutch angle'], ['SIL', 'Silhouette'], ['TXT', 'Caption / text only'],
];
export const STATUSES = [
  ['plan', 'Planning'], ['art', 'Placing art'], ['letter', 'Lettering'], ['done', 'Done'],
];

export function defaultSettings() {
  return {
    pageW: 1800, pageH: 2700,
    margin: 70, gutter: 70, gutterY: 70, linked: true,     // margin = panel border to canvas edge; linked keeps gutter = margin
    borderW: 6, borderColor: '#111111', panelColor: '#ffffff', pageColor: '#ffffff',
    rtl: false,
    guides: { cols: 0, rows: 0, show: true },   // row / column guides inside the margin, spaced by the gutter
    bubble: { fill: '#ffffff', stroke: '#111111', strokeW: 4, font: 'Comic Neue', size: 44, bold: true, italic: false, color: '#111111', shape: 'oval' },
  };
}
export function newPanel(pts) { return { id: uid('pn'), pts, shot: '', notes: '', dialogue: '', imgs: [], color: null }; }
export function newPage(project, name) {
  const s = project.settings, m = s.margin;
  return {
    id: uid('pg'), name: name || 'Page ' + (project.pages.length + 1), status: 'plan', notes: '',
    panels: [newPanel(rectPts(m, m, s.pageW - 2 * m, s.pageH - 2 * m))], groups: [],
  };
}
export function newProject(name, settings = {}) {
  const now = Date.now();
  const p = { format: 'comix-assembly', version: 1, id: uid('pj'), name: name || 'Untitled comic', created: now, updated: now, description: '', settings: { ...defaultSettings(), ...settings }, pages: [], assets: {}, notes: [], cover: null };
  p.pages.push(newPage(p));
  return p;
}
/** Older or partial files: fill in anything missing. */
export function normalize(p) {
  const raw = p.settings || {};
  p.settings = { ...defaultSettings(), ...raw };
  p.settings.gutterY = raw.gutterY ?? raw.gutter ?? p.settings.gutter; // older comics had one gutter for both
  p.settings.bubble = { ...defaultSettings().bubble, ...(p.settings.bubble || {}) };
  p.settings.guides = { ...defaultSettings().guides, ...(p.settings.guides || {}) };
  p.pages ||= []; p.assets ||= {}; p.notes ||= [];
  for (const pg of p.pages) {
    pg.panels ||= []; pg.groups ||= []; pg.status ||= 'plan'; pg.notes ||= '';
    for (const pn of pg.panels) { pn.imgs ||= []; pn.notes ||= ''; pn.shot ||= ''; pn.dialogue ||= ''; }
    for (const g of pg.groups) {
      for (const b of g.bubbles) { if ('wrap' in b) delete b.wrap; b.w ??= null; b.h ??= null; b.tail.root ??= null; }
      for (const ln of g.links || []) { ln.pts ||= []; ln.ra ??= null; ln.rb ??= null; }
    }
  }
  return p;
}

// ------------------------------------------------------------------ IndexedDB (web version)

let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open('comix-assembly', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('assets'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error);
  });
}

// ------------------------------------------------------------------ API

export async function listProjects() {
  const list = D ? await D.listProjects() : await tx('projects', 'readonly', (s) => s.getAll());
  return (list || []).map(normalize).sort((a, b) => b.updated - a.updated);
}
export async function saveProject(p) {
  p.updated = Date.now();
  const data = clone(p);
  if (D) await D.saveProject(data); else await tx('projects', 'readwrite', (s) => s.put(data));
}
export async function deleteProject(p) {
  if (D) return D.deleteProject(p.id);
  await tx('projects', 'readwrite', (s) => s.delete(p.id));
  await tx('assets', 'readwrite', (s) => { for (const a of Object.values(p.assets || {})) s.delete(p.id + '/' + a.file); });
}
export async function renameProject(p, name) {
  p.name = name;
  await saveProject(p);
  if (D) await D.renameProjectFolder(p.id, name);
}

const extOf = (name, type) => (/\.(png|jpe?g|webp|gif|bmp|avif)$/i.exec(name || '')?.[1] || (type || 'image/png').split('/')[1] || 'png').toLowerCase().replace('jpeg', 'jpg');
const mimeOf = (file) => ({ jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' })[file.split('.').pop()] || 'image/png';

/** Copy an image into the project. data: Blob | Uint8Array. Returns the asset record. */
export async function addAsset(p, name, data) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mimeOf('x.' + extOf(name)) });
  const img = await blobToImage(blob);
  const id = uid('as'), file = id + '.' + extOf(name, blob.type);
  if (D) { await saveProject(p); await D.writeAsset(p.id, file, new Uint8Array(await blob.arrayBuffer())); }
  else await tx('assets', 'readwrite', (s) => s.put(blob, p.id + '/' + file));
  const rec = { id, file, name: name || file, w: img.width, h: img.height, added: Date.now() };
  p.assets[id] = rec;
  cache.set(p.id + '/' + id, Promise.resolve(img));
  return rec;
}
/** Store an image file that already has its record in p.assets (used when importing a project file). */
export async function putAssetData(p, file, data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
  if (D) await D.writeAsset(p.id, file, bytes);
  else await tx('assets', 'readwrite', (s) => s.put(new Blob([bytes], { type: mimeOf(file) }), p.id + '/' + file));
  for (const key of [...cache.keys()]) if (key.startsWith(p.id + '/')) { cache.delete(key); ready.delete(key); }
}
export async function removeAsset(p, id) {
  const a = p.assets[id];
  if (!a) return;
  delete p.assets[id];
  cache.delete(p.id + '/' + id);
  if (D) await D.deleteAsset(p.id, a.file); else await tx('assets', 'readwrite', (s) => s.delete(p.id + '/' + a.file));
}
export async function assetBlob(p, id) {
  const a = p.assets[id];
  if (!a) return null;
  if (D) { const bytes = await D.readAsset(p.id, a.file); return bytes ? new Blob([bytes], { type: mimeOf(a.file) }) : null; }
  return tx('assets', 'readonly', (s) => s.get(p.id + '/' + a.file));
}

// decoded images, shared by every view
const cache = new Map();
const ready = new Map();
const listeners = new Set();
export const onImageLoaded = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const notify = debounce(() => listeners.forEach((fn) => fn()), 16);
/** Returns the decoded image if it is loaded, otherwise starts loading it and returns null. */
export function imageOf(p, id) {
  const key = p.id + '/' + id;
  if (ready.has(key)) return ready.get(key);
  if (!cache.has(key)) {
    cache.set(key, assetBlob(p, id).then((b) => (b ? blobToImage(b) : null)).catch(() => null));
  }
  cache.get(key).then((img) => { if (img && !ready.has(key)) { ready.set(key, img); notify(); } });
  return null;
}
export function loadImage(p, id) { imageOf(p, id); return cache.get(p.id + '/' + id); }
