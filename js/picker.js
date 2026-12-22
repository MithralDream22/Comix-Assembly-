// Choosing images: the AI Atelier browser (left column in Assemble, and inside the picker) and the
// big image picker pop-up, used for filling a panel and for embedding images in notes.

import { h, toast, select as selectEl, lsGet, lsSet } from './util.js';
import { app } from './app.js';
import { addAsset, assetBlob } from './store.js';
import * as atelier from './atelier.js';
import { platform } from './platform.js';

const assetUrls = new Map();
/** Blob URL of one of the comic's images (cached for the session). */
export function assetUrl(project, id) {
  const key = project.id + '/' + id;
  if (!assetUrls.has(key)) assetUrls.set(key, assetBlob(project, id).then((b) => (b ? URL.createObjectURL(b) : '')).catch(() => ''));
  return assetUrls.get(key);
}
/** How often each image is used in the comic's panels. */
export function assetUsage(project) {
  const n = {};
  for (const pg of project.pages) for (const pn of pg.panels) for (const im of pn.imgs) n[im.asset] = (n[im.asset] || 0) + 1;
  return n;
}
const usedPaths = (project) => { const u = assetUsage(project), out = new Set(); for (const a of Object.values(project.assets)) if (a.src?.path && u[a.id]) out.add(a.src.path); return out; };

/** The comic's copy of an AI Atelier image: reused if the comic already has it, else copied in. */
export async function importAtelier(project, img) {
  const have = Object.values(project.assets).find((a) => a.src?.path === img.path);
  if (have) { if (have.src.id == null) { have.src.id = img.id; app.save(); } return have; }
  const rec = await addAsset(project, img.name, await atelier.fileBlob(img.id));
  rec.src = { app: 'AI Atelier', path: img.path, id: img.id };
  app.save();
  return rec;
}

/** The AI Atelier filter saved with a comic (it also names the comic's linked AI Atelier project). */
export function atelierFilter(project) {
  return Object.assign({ project: '', status: ['pre', 'upscaled'], fav: false, q: '' }, project.settings.atelier || {});
}

/**
 * An AI Atelier browser: filter row, image grid and footer. onPick(img, el) runs on click;
 * isOn(img) marks picked images; draggable lets images be dragged onto panels.
 */
export function atelierBrowser(project, { onPick, isOn = null, draggable = false, extraHead = null }) {
  const af = atelierFilter(project);
  const saveAf = () => { project.settings.atelier = { ...af }; app.save(); };
  const head = h('div.at-head'), body = h('div.lib-body.at-body'), foot = h('div.at-foot');
  let info = null, list = [], total = 0, seq = 0, qTimer = 0;
  function redraw() {
    const used = usedPaths(project);
    body.replaceChildren(...list.map((img) => {
      const el = h('img', { alt: img.name, loading: 'lazy' });
      atelier.thumbUrl(img.id).then((u) => { el.src = u; });
      const st = atelier.STATUSES.find((x) => x.key === img.status);
      const item = h('div.lib-item.at-item' + (isOn?.(img) ? '.on' : ''), {
        title: `${img.name}\n${img.width} × ${img.height} · ${st?.label || ''}${img.fav ? ' · ★' : ''}`, draggable,
        style: { '--st': st?.color || 'transparent' },
        on: {
          dragstart: (e) => { e.dataTransfer.setData('text/x-atelier-image', JSON.stringify(img)); e.dataTransfer.effectAllowed = 'copy'; },
          click: () => onPick(img, item),
        },
      }, el, img.fav ? h('span.at-fav', '★') : null, used.has(img.path) ? h('span.used', { title: 'Already used in this comic' }, '✓') : null);
      return item;
    }));
    if (!list.length) body.append(h('div.small.muted', { style: { gridColumn: '1/-1', padding: '8px 2px' } }, info ? 'No images match this filter.' : ''));
  }
  async function load(more = false) {
    const my = ++seq;
    const r = await atelier.images({ project: af.project, status: af.status, fav: af.fav, q: af.q, offset: more ? list.length : 0, limit: 120 });
    if (my !== seq) return;
    if (!r) { list = []; total = 0; } else { list = more ? list.concat(r.images) : r.images; total = r.total; }
    redraw();
    foot.replaceChildren(...[
      h('span.small.muted.grow', r ? `${list.length} of ${total}` : ''),
      list.length < total ? h('button.btn.small', { on: { click: () => load(true) } }, 'More') : null].filter(Boolean));
  }
  async function build() {
    head.replaceChildren(h('div.small.muted', 'Connecting to AI Atelier…'));
    body.replaceChildren(); foot.replaceChildren();
    info = await atelier.info();
    if (!info) {
      head.replaceChildren(h('div.at-off', h('b', platform === 'android' ? 'AI Atelier isn’t available.' : 'AI Atelier isn’t running.'), h('div.small.muted', (platform === 'android' ? 'Install AI Atelier for Android and give it access to your images to pick them by project and status here.' : 'Start AI Atelier to pick images by project and status here.') + ' Images you already put into this comic stay in its Images tab.'), h('button.btn.small', { on: { click: build } }, '↻ Try again')));
      return;
    }
    const projects = info.projects.filter((p) => !p.archived || p.uuid === af.project);
    if (af.project && af.project !== 'none' && !projects.some((p) => p.uuid === af.project)) af.project = '';
    const q = h('input.input.at-q', { type: 'search', placeholder: 'Search prompts…', value: af.q });
    q.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { af.q = q.value; saveAf(); load(); }, 300); });
    const chips = h('div.at-chips', atelier.STATUSES.map((st) => h('button.at-chip' + (af.status.includes(st.key) ? '.on' : ''), {
      style: { '--st': st.color }, title: af.status.length ? 'Show images with this status too' : 'Only this status',
      on: { click: (e) => { af.status = af.status.includes(st.key) ? af.status.filter((k) => k !== st.key) : [...af.status, st.key]; e.currentTarget.classList.toggle('on'); saveAf(); load(); } },
    }, h('i'), st.label)));
    chips.prepend(h('button.at-chip.fav' + (af.fav ? '.on' : ''), { title: 'Only favourites', on: { click: (e) => { af.fav = !af.fav; e.currentTarget.classList.toggle('on'); saveAf(); load(); } } }, '★'));
    const proj = selectEl([['', 'All projects'], ['none', 'No project'], ...projects.map((p) => [p.uuid, `${p.name} · ${p.count}`])], af.project, (v) => { af.project = v; saveAf(); load(); }, 'The AI Atelier project this comic draws from');
    head.replaceChildren(extraHead ? h('div.row', proj, extraHead) : proj, chips, q);
    load();
  }
  return { head, body, foot, build, redraw };
}

/**
 * The image picker pop-up: a big grid of AI Atelier's images and this comic's own.
 *   title:    heading
 *   onPick:   async ({kind: 'atelier', img} | {kind: 'asset', asset}) → true when done (closes)
 *   multi:    clicks select; an Insert button hands over all picks (onPickMany(list))
 *   onFiles:  shows "From files…" (the picker closes first)
 *   which:    'atelier' or 'comic' to open on that tab
 */
export function openImagePicker(project, { title = 'Images', onPick = null, multi = false, onPickMany = null, onFiles = null, which = null, hint = '' } = {}) {
  let tab = which || lsGet('comix.pickerTab', atelier.supported() ? 'atelier' : 'comic');
  if (tab === 'atelier' && !atelier.supported()) tab = 'comic';
  let size = lsGet('comix.pickerSize', 180);
  const picks = []; // multi: [{kind, img|asset, key}]
  const keyOf = (p) => (p.kind === 'atelier' ? 'a' + p.img.id : 'c' + p.asset.id);
  const close = () => { back.remove(); removeEventListener('keydown', key, true); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const insertBtn = multi ? h('button.btn.primary', { disabled: true, on: { click: async () => { if (picks.length && (await onPickMany(picks.map(({ key: _k, ...p }) => p))) !== false) close(); } } }, 'Insert') : null;
  const syncInsert = () => { if (insertBtn) { insertBtn.disabled = !picks.length; insertBtn.textContent = picks.length > 1 ? `Insert ${picks.length} images` : 'Insert'; } };
  async function choose(p, el) {
    if (multi) {
      const k = keyOf(p), i = picks.findIndex((x) => x.key === k);
      if (i >= 0) picks.splice(i, 1); else picks.push({ ...p, key: k });
      el?.classList.toggle('on', i < 0); syncInsert();
      return;
    }
    if (await onPick(p)) close();
  }
  const at = atelierBrowser(project, { onPick: (img, el) => choose({ kind: 'atelier', img }, el), isOn: (img) => picks.some((x) => x.key === 'a' + img.id) });
  const comicBody = h('div.lib-body.pk-comic');
  function drawComic() {
    const used = assetUsage(project);
    const items = Object.values(project.assets).sort((a, b) => (b.added || 0) - (a.added || 0));
    comicBody.replaceChildren(...items.map((a) => {
      const img = h('img', { alt: a.name, loading: 'lazy' });
      assetUrl(project, a.id).then((u) => { img.src = u; });
      const el = h('div.lib-item' + (picks.some((x) => x.key === 'c' + a.id) ? '.on' : ''), { title: `${a.name}\n${a.w} × ${a.h}`, on: { click: () => choose({ kind: 'asset', asset: a }, el) } },
        img, used[a.id] ? h('span.used', { title: `Used ${used[a.id]}× in this comic` }, used[a.id]) : null);
      return el;
    }));
    if (!items.length) comicBody.append(h('div.small.muted', { style: { gridColumn: '1/-1', padding: '8px 2px' } }, 'This comic has no images yet.'));
  }
  const atWrap = h('div.pk-pane', at.head, at.body, at.foot), comicWrap = h('div.pk-pane', comicBody);
  const tabs = h('div.side-tabs');
  function show() {
    lsSet('comix.pickerTab', tab);
    tabs.replaceChildren(...[
      atelier.supported() ? h('button.side-tab' + (tab === 'atelier' ? '.on' : ''), { on: { click: () => { tab = 'atelier'; show(); } } }, '🗂️ AI Atelier') : null,
      h('button.side-tab' + (tab === 'comic' ? '.on' : ''), { on: { click: () => { tab = 'comic'; show(); } } }, `This comic · ${Object.keys(project.assets).length}`)].filter(Boolean));
    atWrap.classList.toggle('hidden', tab !== 'atelier'); comicWrap.classList.toggle('hidden', tab !== 'comic');
    if (tab === 'atelier' && !at.body.childElementCount) at.build(); else if (tab === 'atelier') at.redraw(); else drawComic();
  }
  const sizeIn = h('input', { type: 'range', min: 100, max: 360, step: 10, value: size, title: 'Thumbnail size', 'aria-label': 'Thumbnail size' });
  const box = h('div.modal.picker', { style: { '--thumb': size + 'px' } },
    h('div.pk-top', h('div.modal-title.grow', title),
      h('label.pk-size', h('span', '▫'), sizeIn, h('span', '◻')),
      h('button.icon-btn', { title: 'Close (Esc)', 'aria-label': 'Close', on: { click: close } }, '✕')),
    tabs, atWrap, comicWrap,
    h('div.modal-btns', h('span.small.muted.grow', hint || (multi ? 'Click images to pick them, then Insert.' : 'Click an image to use it.')),
      onFiles ? h('button.btn', { on: { click: () => { close(); onFiles(); } } }, '📁 From files…') : null,
      h('button.btn', { on: { click: close } }, 'Cancel'), insertBtn));
  sizeIn.addEventListener('input', () => { size = Number(sizeIn.value); box.style.setProperty('--thumb', size + 'px'); lsSet('comix.pickerSize', size); });
  const back = h('div.modal-back', { on: { pointerdown: (e) => { if (e.target === back) close(); } } }, box);
  document.body.append(back);
  addEventListener('keydown', key, true);
  show();
  return { close };
}

/** For error toasts from the pickers. */
export const pickFailed = (e) => { toast(e?.message || String(e)); return false; };
