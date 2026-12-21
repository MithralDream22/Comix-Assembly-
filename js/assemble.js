// Assemble mode: fill panels with images (each image stays under its panel's stencil) and letter the
// page with speech-bubble groups.

import { h, seg, slider, switchEl, colorField, select as selectEl, toast, uid, clone, clamp } from './util.js';
import { app } from './app.js';
import { bounds, centroid, tracePath, contains, dist, rotate } from './geom.js';
import { addAsset, removeAsset, imageOf, assetBlob, isDesktop, STATUSES, SHOTS } from './store.js';
import { drawImg, groupPanel } from './render.js';
import { SHAPES, FONTS, MAX_BENDS, newBubble, newGroup, newLink, body, fontOf, tailTip, tailAnchor, anchorFromPoint, hitBubble, hitLink, hitTailTip, coreCorners, groupBounds, linkGeometry, pointToUv, bendInsertPoint } from './bubbles.js';
import { lsGet, lsSet } from './util.js';
import { icon } from './plan.js';
import { state } from './state.js';
import * as atelier from './atelier.js';

export function assembleMode(E) {
  const page = E.page, project = E.project;
  let drag = null, hoverPanel = null, editor = null;
  const prefs = Object.assign({ place: 'above', link: 'trail' }, lsGet('comix.assemble.v1', {}));
  const savePrefs = () => lsSet('comix.assemble.v1', prefs);

  // ------------------------------------------------------------------ selection helpers
  const selImg = () => { const pn = E.panel(E.sel?.panel); return pn && E.sel.img ? { pn, im: pn.imgs.find((i) => i.id === E.sel.img) } : null; };
  const selBubble = () => { const g = E.group(E.sel?.group); return g ? { g, b: g.bubbles.find((b) => b.id === E.sel.bubble) || null } : null; };

  // ------------------------------------------------------------------ images
  function imgCorners(im) {
    const a = project.assets[im.asset]; if (!a) return [];
    const hw = (a.w * im.s) / 2, hh = (a.h * im.s) / 2, c = { x: im.x, y: im.y };
    return [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }].map((p) => rotate({ x: c.x + p.x, y: c.y + p.y }, c, im.rot || 0));
  }
  const rotKnob = (im) => { const cs = imgCorners(im), top = { x: (cs[0].x + cs[1].x) / 2, y: (cs[0].y + cs[1].y) / 2 }, u = { x: Math.sin(im.rot || 0), y: -Math.cos(im.rot || 0) }; return { x: top.x + u.x * 34 / E.view.z, y: top.y + u.y * 34 / E.view.z }; };
  /** Place an image so it covers the panel (or fits inside it). */
  function fitInto(im, pn, mode = 'cover') {
    const a = project.assets[im.asset], b = bounds(pn.pts);
    const k = mode === 'cover' ? Math.max(b.w / a.w, b.h / a.h) : Math.min(b.w / a.w, b.h / a.h);
    im.s = k; im.x = b.x + b.w / 2; im.y = b.y + b.h / 2; im.rot = 0;
  }
  function putImage(assetId, pn, at = null) {
    const im = { id: uid('im'), asset: assetId, x: 0, y: 0, s: 1, rot: 0, flip: false, opacity: 1 };
    fitInto(im, pn, 'cover');
    if (at && pn.imgs.length) { im.x = at.x; im.y = at.y; }
    pn.imgs.push(im);
    if (page.status === 'plan') page.status = 'art';
    return im;
  }
  async function importFiles(files, targetPanel = null, at = null) {
    const list = [];
    for (const f of files) {
      if (!/^image\//.test(f.type || '') && !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name || '')) continue;
      try { list.push(await addAsset(project, f.name, f.data || f)); } catch (e) { console.error(e); toast('Could not read ' + (f.name || 'image')); }
    }
    if (!list.length) return [];
    app.save();
    if (targetPanel) {
      E.commit();
      const empties = page.panels.filter((p) => p !== targetPanel && !p.imgs.length);
      list.forEach((a, i) => { const pn = i === 0 ? targetPanel : empties[i - 1]; if (pn) putImage(a.id, pn, i === 0 ? at : null); });
      const last = targetPanel.imgs[targetPanel.imgs.length - 1];
      E.sel = { panel: targetPanel.id, img: last.id };
      E.changed();
    }
    buildLibrary(); E.refreshSide();
    toast(list.length === 1 ? 'Image added' : `${list.length} images added`);
    return list;
  }
  async function pickImages() {
    let files;
    if (isDesktop) files = await window.desktop.openImages();
    else files = await new Promise((res) => { const inp = h('input', { type: 'file', accept: 'image/*', multiple: true }); inp.onchange = () => res([...inp.files]); inp.click(); });
    if (!files?.length) return;
    const pn = E.panel(E.sel?.panel);
    await importFiles(files, pn && !pn.imgs.length ? pn : null);
  }

  // ------------------------------------------------------------------ library (left column)
  const libBody = h('div.lib-body');
  const library = h('div.lib-wrap', h('div.lib-head', h('span.small.muted.grow', 'Drag onto a panel, or select a panel and click'), h('button.btn.small', { title: 'Add images to this comic', on: { click: pickImages } }, '＋ Add')), libBody);
  const urls = new Map();
  function thumbUrl(id) {
    if (urls.has(id)) return urls.get(id);
    const pr = assetBlob(project, id).then((b) => (b ? URL.createObjectURL(b) : ''));
    urls.set(id, pr);
    return pr;
  }
  function usage() { const n = {}; for (const pg of project.pages) for (const pn of pg.panels) for (const im of pn.imgs) n[im.asset] = (n[im.asset] || 0) + 1; return n; }
  function buildLibrary() {
    const used = usage();
    const items = Object.values(project.assets).sort((a, b) => (b.added || 0) - (a.added || 0));
    libBody.replaceChildren(...items.map((a) => {
      const img = h('img', { alt: a.name });
      thumbUrl(a.id).then((u) => { img.src = u; });
      return h('div.lib-item', {
        title: `${a.name}\n${a.w} × ${a.h}\nDrag onto a panel, or click to put it in the selected panel`, draggable: true,
        on: {
          dragstart: (e) => { e.dataTransfer.setData('text/x-comix-asset', a.id); e.dataTransfer.effectAllowed = 'copy'; },
          click: () => { const pn = E.panel(E.sel?.panel); if (!pn) { toast('Select a panel first, or drag the image onto one'); return; } E.commit(); const im = putImage(a.id, pn); E.sel = { panel: pn.id, img: im.id }; E.changed(); E.refreshSide(); buildLibrary(); },
        },
      }, img, used[a.id] ? h('span.used', { title: `Used ${used[a.id]}× in this comic` }, used[a.id]) : null,
      h('button.icon-btn.sm.x', { title: 'Remove from the library', on: { click: async (e) => { e.stopPropagation(); if (used[a.id]) { toast('This image is still used in a panel'); return; } await removeAsset(project, a.id); app.save(); buildLibrary(); } } }, '✕'));
    }));
    if (!items.length) libBody.append(h('div.small.muted', { style: { gridColumn: '1/-1', padding: '8px 2px' } }, 'Add images with ＋, or drop files from your file manager here or straight onto a panel.'));
  }
  library.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); library.classList.add('drop'); } });
  library.addEventListener('dragleave', () => library.classList.remove('drop'));
  library.addEventListener('drop', (e) => { e.preventDefault(); library.classList.remove('drop'); importFiles([...e.dataTransfer.files]); });

  // dropping on the page
  const st = E.stage;
  const onDragOver = (e) => {
    const types = [...e.dataTransfer.types];
    if (!types.includes('Files') && !types.includes('text/x-comix-asset') && !types.includes('text/x-atelier-image')) return;
    e.preventDefault();
    const pn = E.panelAt(E.toPage(e));
    if (pn !== hoverPanel) { hoverPanel = pn; E.redraw(); }
  };
  const onDrop = (e) => {
    e.preventDefault();
    const p = E.toPage(e), pn = E.panelAt(p); hoverPanel = null; E.redraw();
    if (!pn) { if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); else toast('Drop it onto a panel'); return; }
    const at = e.dataTransfer.getData('text/x-atelier-image');
    if (at) { try { placeAtelier(JSON.parse(at), pn, p); } catch { /* not ours */ } return; }
    const id = e.dataTransfer.getData('text/x-comix-asset');
    if (id && project.assets[id]) { E.commit(); const im = putImage(id, pn, p); E.sel = { panel: pn.id, img: im.id }; E.changed(); E.refreshSide(); buildLibrary(); return; }
    if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files], pn, p);
  };
  const onDragLeave = () => { if (hoverPanel) { hoverPanel = null; E.redraw(); } };
  const onPaste = async (e) => {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    const pn = E.panel(E.sel?.panel);
    importFiles(files.map((f, i) => Object.assign(f, { name: f.name || `pasted-${i + 1}.png` })), pn);
  };

  // ------------------------------------------------------------------ AI Atelier
  // Look images up in AI Atelier by project and status, then click / drag them into panels.
  // The filter is saved with the comic, so a comic stays linked to its Atelier project.
  const af = Object.assign({ project: '', status: ['pre', 'upscaled'], fav: false, q: '' }, project.settings.atelier || {});
  const saveAf = () => { project.settings.atelier = { ...af }; app.save(); };
  const usedPaths = () => { const u = usage(), out = new Set(); for (const a of Object.values(project.assets)) if (a.src?.path && u[a.id]) out.add(a.src.path); return out; };

  /** The asset for an Atelier image: reused if this comic already has it, else copied in. */
  async function importAtelier(img) {
    const have = Object.values(project.assets).find((a) => a.src?.path === img.path);
    if (have) return have;
    const rec = await addAsset(project, img.name, await atelier.fileBlob(img.id));
    rec.src = { app: 'AI Atelier', path: img.path };
    app.save();
    return rec;
  }
  async function placeAtelier(img, pn, at = null) {
    if (!pn) { toast('Select a panel first, or drag the image onto one'); return false; }
    let a;
    try { a = await importAtelier(img); } catch (e) { toast(e.message); return false; }
    E.commit();
    const im = putImage(a.id, pn, at);
    E.sel = { panel: pn.id, img: im.id };
    E.changed(); E.refreshSide(); sideAt.redraw(); buildLeftCount();
    return true;
  }

  /**
   * An AI Atelier browser: filter row, image grid and footer. Used in the left column and, bigger,
   * in the image picker. onPick(img) runs on click; draggable lets images be dragged onto panels.
   */
  function atelierBrowser({ onPick, draggable = false, extraHead = null }) {
    const head = h('div.at-head'), body = h('div.lib-body.at-body'), foot = h('div.at-foot');
    let info = null, list = [], total = 0, seq = 0, qTimer = 0;
    function redraw() {
      const used = usedPaths();
      body.replaceChildren(...list.map((img) => {
        const el = h('img', { alt: img.name, loading: 'lazy' });
        atelier.thumbUrl(img.id).then((u) => { el.src = u; });
        const st = atelier.STATUSES.find((x) => x.key === img.status);
        return h('div.lib-item.at-item', {
          title: `${img.name}\n${img.width} × ${img.height} · ${st?.label || ''}${img.fav ? ' · ★' : ''}`, draggable,
          style: { '--st': st?.color || 'transparent', '--ar': img.width && img.height ? `${img.width} / ${img.height}` : '1' },
          on: {
            dragstart: (e) => { e.dataTransfer.setData('text/x-atelier-image', JSON.stringify(img)); e.dataTransfer.effectAllowed = 'copy'; },
            click: () => onPick(img),
          },
        }, el, img.fav ? h('span.at-fav', '★') : null, used.has(img.path) ? h('span.used', { title: 'Already used in this comic' }, '✓') : null);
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
        head.replaceChildren(h('div.at-off', h('b', 'AI Atelier isn’t running.'), h('div.small.muted', 'Start AI Atelier to pick images by project and status here. Images you already put into this comic stay in its Images tab.'), h('button.btn.small', { on: { click: build } }, '↻ Try again')));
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
  const sideAt = atelierBrowser({
    draggable: true,
    onPick: (img) => { const pn = E.panel(E.sel?.panel); if (pn) placeAtelier(img, pn); else openPicker(null, 'atelier'); },
    extraHead: h('button.icon-btn.sm', { title: 'Open the big image picker', 'aria-label': 'Open the big image picker', on: { click: () => openPicker(E.panel(E.sel?.panel), 'atelier') } }, '⤢'),
  });
  const atPane = h('div.lib-wrap.at-wrap', sideAt.head, sideAt.body, sideAt.foot);
  const buildAtelier = () => sideAt.build();

  // ------------------------------------------------------------------ the image picker (pop-up)
  // A big view of AI Atelier and of this comic's images, for choosing what goes into a panel.
  // On phones it fills the screen. Picking puts the image in the panel and closes the picker.
  function openPicker(pn, which = null) {
    let tab = which || lsGet('comix.pickerTab', atelier.supported() ? 'atelier' : 'comic');
    if (tab === 'atelier' && !atelier.supported()) tab = 'comic';
    let size = lsGet('comix.pickerSize', 180);
    const close = () => { back.remove(); removeEventListener('keydown', key, true); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const target = () => pn || E.panel(E.sel?.panel);
    const done = async (fn) => { const t = target(); if (!t) { toast('Select a panel first'); return; } if (await fn(t)) close(); };
    const at = atelierBrowser({ onPick: (img) => done((t) => placeAtelier(img, t)) });
    const comicBody = h('div.lib-body.pk-comic');
    function drawComic() {
      const used = usage();
      const items = Object.values(project.assets).sort((a, b) => (b.added || 0) - (a.added || 0));
      comicBody.replaceChildren(...items.map((a) => {
        const img = h('img', { alt: a.name, loading: 'lazy' });
        thumbUrl(a.id).then((u) => { img.src = u; });
        return h('div.lib-item', { title: `${a.name}\n${a.w} × ${a.h}`, style: { '--ar': `${a.w} / ${a.h}` },
          on: { click: () => done((t) => { E.commit(); const im = putImage(a.id, t); E.sel = { panel: t.id, img: im.id }; E.changed(); E.refreshSide(); buildLibrary(); return true; }) } },
        img, used[a.id] ? h('span.used', { title: `Used ${used[a.id]}× in this comic` }, used[a.id]) : null);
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
      if (tab === 'atelier' && !at.body.childElementCount) at.build(); else if (tab === 'comic') drawComic();
    }
    const sizeIn = h('input', { type: 'range', min: 100, max: 360, step: 10, value: size, title: 'Thumbnail size', 'aria-label': 'Thumbnail size' });
    const box = h('div.modal.picker', { style: { '--thumb': size + 'px' } },
      h('div.pk-top', h('div.modal-title.grow', pn ? `Image for panel ${page.panels.indexOf(pn) + 1}` : 'Images'),
        h('label.pk-size', h('span', '▫'), sizeIn, h('span', '◻')),
        h('button.icon-btn', { title: 'Close (Esc)', 'aria-label': 'Close', on: { click: close } }, '✕')),
      tabs, atWrap, comicWrap,
      h('div.modal-btns', h('span.small.muted.grow', 'Click an image to put it in the panel.'),
        h('button.btn', { on: { click: async () => { const t = target(); close(); if (t) E.sel = { panel: t.id }; await pickImages(); } } }, '📁 From files…'),
        h('button.btn', { on: { click: close } }, 'Cancel')));
    sizeIn.addEventListener('input', () => { size = Number(sizeIn.value); box.style.setProperty('--thumb', size + 'px'); lsSet('comix.pickerSize', size); });
    const back = h('div.modal-back', { on: { pointerdown: (e) => { if (e.target === back) close(); } } }, box);
    document.body.append(back);
    addEventListener('keydown', key, true);
    show();
  }

  // ------------------------------------------------------------------ bubbles
  const bubbleStyle = () => ({ ...project.settings.bubble });
  function rememberStyle(b, g) {
    Object.assign(project.settings.bubble, { font: b.font, size: b.size, bold: b.bold, italic: b.italic, color: b.color, shape: b.shape, fill: g.fill, stroke: g.stroke, strokeW: g.strokeW });
  }
  function addBubbleAt(p) {
    E.commit();
    const st0 = bubbleStyle();
    const b = newBubble(p.x, p.y, st0, '');
    const g = newGroup(b, st0, prefs.place);
    if (g.place === 'below') { const pn = E.panelAt(p); if (pn) g.panel = pn.id; else g.place = 'above'; }
    page.groups.push(g);
    if (page.status === 'plan' || page.status === 'art') page.status = 'letter';
    E.sel = { group: g.id, bubble: b.id };
    E.changed(); E.refreshSide();
    startEdit(g, b, true);
  }
  function chainBubble(type = prefs.link) {
    const sb = selBubble();
    if (!sb?.b) { toast('Select a bubble first, then chain the next one to it'); return; }
    E.commit();
    const { g, b } = sb, bd = body(b);
    const nb = newBubble(0, 0, { ...b, shape: b.shape }, '');
    Object.assign(nb, { font: b.font, size: b.size, bold: b.bold, italic: b.italic, color: b.color, align: b.align, pad: b.pad });
    nb.tail.on = false;
    const s = project.settings, rtl = s.rtl ? -1 : 1;
    if (type === 'merge') { nb.x = b.x + rtl * bd.ext.x * 0.9; nb.y = b.y + bd.ext.y * 1.2; }
    else { nb.x = b.x + rtl * bd.ext.x * 0.55; nb.y = b.y + bd.ext.y * 2 + Math.min(bd.ext.x, bd.ext.y) * 0.9; }
    // the speaker's tail (if it is still the default one) swings to the side away from the chain
    if (b.tail.x == null) b.tail.side = -rtl;
    g.bubbles.push(nb);
    g.links.push(newLink(b.id, nb.id, type));
    prefs.link = type; savePrefs();
    E.sel = { group: g.id, bubble: nb.id };
    E.changed(); E.refreshSide();
    startEdit(g, nb, true);
  }
  function deleteBubble(g, b) {
    E.commit();
    g.bubbles = g.bubbles.filter((x) => x !== b);
    // keep the chain together: bubbles that hung off this one attach to whatever it hung off
    const ins = g.links.filter((l) => l.b === b.id), outs = g.links.filter((l) => l.a === b.id);
    g.links = g.links.filter((l) => l.a !== b.id && l.b !== b.id);
    if (ins[0]) for (const o of outs) g.links.push(newLink(ins[0].a, o.b, o.type));
    else if (outs.length > 1) for (const o of outs.slice(1)) g.links.push(newLink(outs[0].b, o.b, o.type));
    if (!g.bubbles.length) page.groups = page.groups.filter((x) => x !== g);
    E.sel = null; E.changed(); E.refreshSide();
  }
  /** Hit test bubbles, topmost first. Groups under the stencil only count inside their panel. */
  function hitGroups(p) {
    const order = [...page.groups.filter((g) => g.place !== 'below' || !groupPanel(page, g))].reverse()
      .concat([...page.groups.filter((g) => g.place === 'below' && groupPanel(page, g))].reverse());
    for (const g of order) {
      const pn = groupPanel(page, g);
      if (pn && !contains(pn.pts, p)) continue;
      const b = hitBubble(g, p);
      if (b) return { g, b };
      const l = hitLink(g, p, 3 / E.view.z);
      if (l) return { g, b: g.bubbles.find((x) => x.id === l.ln.a) || g.bubbles[0], link: l.ln };
    }
    return null;
  }

  // ------------------------------------------------------------------ handles of the selected bubble group
  /** Every draggable handle of the selected group, in priority order. */
  function groupHandles(g, b) {
    const out = [];
    for (const x of g.bubbles) if (x.tail.on) { const T = tailTip(x); out.push({ kind: 'tail', b: x, p: { x: x.x + T.x, y: x.y + T.y } }); }
    if (b) {
      if (b.tail.on) { const A = tailAnchor(b); out.push({ kind: 'tailroot', b, p: { x: b.x + A.x, y: b.y + A.y } }); }
      coreCorners(b).forEach((c, i) => out.push({ kind: 'resize', b, i, p: c }));
    }
    for (const ln of g.links) {
      const geo = linkGeometry(g, ln);
      if (!geo) continue;
      geo.bends.forEach((q, i) => out.push({ kind: 'bend', ln, geo, i, p: q }));
      out.push({ kind: 'anchor', ln, end: 'a', geo, p: geo.aEdge }, { kind: 'anchor', ln, end: 'b', geo, p: geo.bEdge });
      if ((ln.pts || []).length < MAX_BENDS) { const ins = bendInsertPoint(geo); out.push({ kind: 'addbend', ln, geo, at: ins.at, p: ins.p }); }
    }
    return out;
  }
  function handleAt(p) {
    const sb = selBubble();
    if (!sb) return null;
    const r = E.hr * 1.3;
    return groupHandles(sb.g, sb.b).find((hd) => dist(hd.p, p) <= r) || null;
  }
  /** Insert a bend point where the user double-clicked on a connector (kept in order along the curve). */
  function addBendAt(g, ln, geo, p) {
    if ((ln.pts || []).length >= MAX_BENDS) { toast(`A link can have up to ${MAX_BENDS} bend points`); return; }
    const near = (q) => { let bi = 0, bd = Infinity; geo.line.forEach((s, i) => { const d = dist(s, q); if (d < bd) { bd = d; bi = i; } }); return bi; };
    const at = near(p), idx = geo.bends.filter((q) => near(q) < at).length;
    E.commit();
    ln.pts = ln.pts || [];
    ln.pts.splice(idx, 0, pointToUv(geo.A, geo.B, p));
    E.changed(); E.refreshSide();
  }

  // inline text editing
  function startEdit(g, b, fresh = false) {
    endEdit();
    const ta = h('textarea.text-edit', { value: b.text, spellcheck: true });
    editor = { g, b, ta, fresh, before: b.text };
    E.editing = b.id;
    E.stage.append(ta);
    const place = () => {
      const L = body(b).L, z = E.view.z, c = E.toScreen({ x: b.x, y: b.y });
      Object.assign(ta.style, {
        font: fontOf({ ...b, size: b.size * z }), color: b.color, lineHeight: (L.lh * z) + 'px',
        width: Math.max(L.w, b.size * 2) * z + 8 + 'px', height: Math.max(L.h, L.lh) * z + 4 + 'px',
        left: c.x - (Math.max(L.w, b.size * 2) * z + 8) / 2 + 'px', top: c.y - (Math.max(L.h, L.lh) * z + 4) / 2 + 'px',
        textAlign: b.align === 'left' ? 'left' : 'center',
      });
    };
    editor.place = place;
    ta.addEventListener('input', () => { if (editor.first !== false) { editor.first = false; if (!fresh) E.commit(); } b.text = ta.value; place(); E.changed(); });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); endEdit(); }
      if (e.key === 'Tab') { e.preventDefault(); endEdit(); }
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (editor?.ta === ta) endEdit(); }, 0));
    place(); E.redraw();
    ta.focus(); ta.select();
    setTimeout(() => { if (document.activeElement !== ta && editor?.ta === ta) ta.focus(); }, 0);
  }
  function endEdit() {
    if (!editor) return;
    const { g, b, ta } = editor;
    editor = null; E.editing = null; ta.remove();
    if (!b.text.trim() && g.bubbles.includes(b)) {
      // an empty bubble is dropped (without its own undo step when it was never filled)
      g.bubbles = g.bubbles.filter((x) => x !== b);
      g.links = g.links.filter((l) => l.a !== b.id && l.b !== b.id);
      if (!g.bubbles.length) page.groups = page.groups.filter((x) => x !== g);
      E.sel = g.bubbles.length ? { group: g.id, bubble: g.bubbles[g.bubbles.length - 1].id } : null;
    } else rememberStyle(b, g);
    E.changed(); E.refreshSide();
  }

  // ------------------------------------------------------------------ pointer
  function down(p, e) {
    if (editor) endEdit();
    if (E.tool === 'bubble') { const hit = hitGroups(p); if (hit) { E.sel = { group: hit.g.id, bubble: hit.b.id }; E.refreshSide(); startEdit(hit.g, hit.b); return; } addBubbleAt(p); E.setTool('select'); return; }
    // handles of the current selection first
    const sb = selBubble();
    const hd = handleAt(p);
    if (hd) {
      if (hd.kind === 'tail') { E.sel = { group: sb.g.id, bubble: hd.b.id }; drag = { kind: 'tail', g: sb.g, b: hd.b, moved: false }; E.redraw(); return; }
      if (hd.kind === 'resize') {
        const cs = coreCorners(hd.b), F = cs[(hd.i + 2) % 4];
        drag = { kind: 'resize', b: hd.b, F, sx: hd.i === 1 || hd.i === 2 ? 1 : -1, sy: hd.i >= 2 ? 1 : -1, p0: p, moved: false };
        return;
      }
      if (hd.kind === 'addbend') {
        E.commit(); hd.ln.pts = hd.ln.pts || [];
        hd.ln.pts.splice(hd.at, 0, pointToUv(hd.geo.A, hd.geo.B, hd.p));
        drag = { kind: 'bend', g: sb.g, ln: hd.ln, i: hd.at, moved: true };
        E.changed(); return;
      }
      drag = { ...hd, g: sb.g, kind: hd.kind, p0: p, moved: false };
      return;
    }
    const si = selImg();
    if (si?.im) {
      const cs = imgCorners(si.im), knob = rotKnob(si.im);
      if (dist(knob, p) <= E.hr * 1.4) { drag = { kind: 'rotate', ...si, a0: Math.atan2(p.y - si.im.y, p.x - si.im.x), r0: si.im.rot || 0, moved: false }; return; }
      const ci = cs.findIndex((c) => dist(c, p) <= E.hr * 1.4);
      if (ci >= 0) {
        const anchor = cs[(ci + 2) % 4], corner = cs[ci], L0 = dist(anchor, corner);
        drag = { kind: 'scale', ...si, anchor, u: { x: (corner.x - anchor.x) / L0, y: (corner.y - anchor.y) / L0 }, L0, s0: si.im.s, moved: false };
        return;
      }
    }
    const hit = hitGroups(p);
    if (hit) {
      E.sel = { group: hit.g.id, bubble: hit.b.id }; E.refreshSide();
      const whole = E.keys.shift || hit.g.bubbles.length === 1;
      drag = { kind: 'bubble', g: hit.g, b: hit.b, whole, p0: p, start: hit.g.bubbles.map((b) => ({ id: b.id, x: b.x, y: b.y, tx: b.tail.x, ty: b.tail.y })), moved: false };
      return;
    }
    const pn = E.panelAt(p);
    if (pn) {
      // the image under the pointer in this panel (topmost); else keep dragging the selected one if it is in this panel
      let im = null;
      for (let i = pn.imgs.length - 1; i >= 0; i--) if (contains(imgCorners(pn.imgs[i]), p)) { im = pn.imgs[i]; break; }
      if (!im && si?.pn === pn) im = si.im;
      if (im) { E.sel = { panel: pn.id, img: im.id }; drag = { kind: 'img', pn, im, p0: p, x0: im.x, y0: im.y, moved: false }; E.refreshSide(); E.redraw(); return; }
      E.sel = { panel: pn.id }; E.refreshSide(); E.redraw(); return;
    }
    E.sel = null; E.refreshSide(); E.redraw();
  }
  function move(p) {
    const d = drag; if (!d) return;
    if (!d.moved) { if (d.p0 && dist(p, d.p0) * E.view.z < 2) return; E.commit(); d.moved = true; }
    if (d.kind === 'img') {
      let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      if (E.keys.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      d.im.x = d.x0 + dx; d.im.y = d.y0 + dy;
    } else if (d.kind === 'scale') {
      const proj = Math.max(8 / E.view.z, (p.x - d.anchor.x) * d.u.x + (p.y - d.anchor.y) * d.u.y);
      d.im.s = d.s0 * (proj / d.L0);
      d.im.x = d.anchor.x + (d.u.x * proj) / 2; d.im.y = d.anchor.y + (d.u.y * proj) / 2;
    } else if (d.kind === 'rotate') {
      let r = d.r0 + Math.atan2(p.y - d.im.y, p.x - d.im.x) - d.a0;
      const step = Math.PI / 12;
      if (E.keys.shift) r = Math.round(r / step) * step;
      else if (!E.keys.alt) { const k = Math.round(r / (Math.PI / 2)); if (Math.abs(r - k * Math.PI / 2) < 0.04) r = k * Math.PI / 2; }
      d.im.rot = r;
    } else if (d.kind === 'bubble') {
      const dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      for (const s0 of d.start) {
        if (!d.whole && s0.id !== d.b.id) continue;
        const b = d.g.bubbles.find((x) => x.id === s0.id);
        b.x = Math.round(s0.x + dx); b.y = Math.round(s0.y + dy);
        // a tail that was aimed at someone keeps pointing at them while the bubble moves
        if (s0.tx != null && !d.whole) { b.tail.x = s0.tx - dx; b.tail.y = s0.ty - dy; }
      }
      // under the stencil: the group follows the panel it is dragged into
      if (d.g.place === 'below') { const pn = E.panelAt({ x: d.b.x, y: d.b.y }); if (pn) d.g.panel = pn.id; }
    } else if (d.kind === 'tail') {
      d.b.tail.x = Math.round(p.x - d.b.x); d.b.tail.y = Math.round(p.y - d.b.y); d.b.tail.on = true;
    } else if (d.kind === 'tailroot') {
      d.b.tail.root = anchorFromPoint(d.b, p);
    } else if (d.kind === 'resize') {
      // the opposite corner stays put; the text rewraps to the width; the padding is the minimum
      const b = d.b, ox = b.x, oy = b.y;
      b.w = Math.max(b.size, Math.abs(p.x - d.F.x)); b.h = Math.max(b.size, Math.abs(p.y - d.F.y));
      const core = body(b).core;
      b.w = Math.round(core.w); b.h = Math.round(core.h);
      b.x = Math.round(d.F.x + (d.sx * core.w) / 2); b.y = Math.round(d.F.y + (d.sy * core.h) / 2);
      if (b.tail.x != null) { b.tail.x -= b.x - ox; b.tail.y -= b.y - oy; }
    } else if (d.kind === 'bend') {
      const geo = linkGeometry(d.g, d.ln);
      if (geo) d.ln.pts[d.i] = pointToUv(geo.A, geo.B, p);
    } else if (d.kind === 'anchor') {
      const geo = linkGeometry(d.g, d.ln);
      if (geo) { if (d.end === 'a') d.ln.ra = anchorFromPoint(geo.A, p); else d.ln.rb = anchorFromPoint(geo.B, p); }
    }
    E.redraw();
    if (editor) editor.place();
  }
  function up() {
    const d = drag; drag = null;
    if (d?.moved) { E.changed(); E.refreshSide(); }
  }
  function dbl(p) {
    const hd = handleAt(p);
    if (hd) {
      E.commit();
      if (hd.kind === 'tailroot') { hd.b.tail.root = null; toast('Tail starts at its automatic spot again'); }
      else if (hd.kind === 'resize') { hd.b.w = null; hd.b.h = null; toast('Bubble back to automatic size'); }
      else if (hd.kind === 'bend') hd.ln.pts.splice(hd.i, 1);
      else if (hd.kind === 'anchor') { if (hd.end === 'a') hd.ln.ra = null; else hd.ln.rb = null; }
      else if (hd.kind === 'tail') { hd.b.tail.x = null; hd.b.tail.y = null; }
      E.changed(); E.refreshSide(); return true;
    }
    const sb = selBubble();
    if (sb) { const l = hitLink(sb.g, p, 3 / E.view.z); if (l && !hitBubble(sb.g, p)) { addBendAt(sb.g, l.ln, l.geo, p); return true; } }
    const hit = hitGroups(p);
    if (hit) { E.sel = { group: hit.g.id, bubble: hit.b.id }; E.refreshSide(); startEdit(hit.g, hit.b); return true; }
    const pn = E.panelAt(p);
    if (pn && !pn.imgs.length) { E.sel = { panel: pn.id }; E.refreshSide(); openPicker(pn); return true; }
    return false;
  }
  function hoverAt(p) {
    if (!p) return;
    if (E.tool === 'bubble') { E.canvas.style.cursor = 'text'; return; }
    const sb = selBubble(), si = selImg();
    let cur = '';
    const hd = handleAt(p);
    if (hd) cur = { tail: 'crosshair', resize: hd.i % 2 ? 'nesw-resize' : 'nwse-resize', addbend: 'copy' }[hd.kind] || 'grab';
    else if (si?.im && dist(rotKnob(si.im), p) <= E.hr * 1.4) cur = 'grab';
    else if (si?.im && imgCorners(si.im).some((c) => dist(c, p) <= E.hr * 1.4)) cur = 'nwse-resize';
    else if (hitGroups(p)) cur = 'move';
    else if (E.panelAt(p)) cur = 'pointer';
    E.canvas.style.cursor = cur;
  }
  function key(e) {
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl && k === 'v') { E.setTool('select'); return true; }
    if (!ctrl && k === 't') { E.setTool(E.tool === 'bubble' ? 'select' : 'bubble'); return true; }
    if (!ctrl && k === 'c') { chainBubble(); return true; }
    if (!ctrl && k === 'i') { pickImages(); return true; }
    const sb = selBubble(), si = selImg();
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (sb?.b) {
      if (e.key === 'Delete' || e.key === 'Backspace') { deleteBubble(sb.g, sb.b); return true; }
      if (e.key === 'Enter' || e.key === 'F2') { startEdit(sb.g, sb.b); return true; }
      if (arrows) { E.commit('nudge'); const st = e.shiftKey ? 10 : 1; sb.b.x += arrows[0] * st; sb.b.y += arrows[1] * st; E.changed(); return true; }
      if (ctrl && k === 'd') { E.commit(); const g2 = clone(sb.g); g2.id = uid('bg'); const map = {}; g2.bubbles.forEach((b) => { map[b.id] = uid('bb'); b.id = map[b.id]; b.x += 40; b.y += 40; }); g2.links.forEach((l) => { l.a = map[l.a]; l.b = map[l.b]; }); page.groups.push(g2); E.sel = { group: g2.id, bubble: g2.bubbles[0].id }; E.changed(); E.refreshSide(); return true; }
    }
    if (si?.im) {
      const im = si.im;
      if (e.key === 'Delete' || e.key === 'Backspace') { E.commit(); si.pn.imgs = si.pn.imgs.filter((x) => x !== im); E.sel = { panel: si.pn.id }; E.changed(); E.refreshSide(); buildLibrary(); return true; }
      if (arrows) { E.commit('nudge'); const st = e.shiftKey ? 10 : 1; im.x += arrows[0] * st; im.y += arrows[1] * st; E.changed(); return true; }
      if (e.key === '[' || e.key === ']') { E.commit('rot'); im.rot = (im.rot || 0) + (e.key === ']' ? 1 : -1) * (e.shiftKey ? Math.PI / 12 : Math.PI / 180); E.changed(); E.refreshSide(); return true; }
      if (k === 'f' && !ctrl) { E.commit(); im.flip = !im.flip; E.changed(); return true; }
      if (ctrl && k === 'd') { E.commit(); const c = { ...im, id: uid('im'), x: im.x + 30, y: im.y + 30 }; si.pn.imgs.push(c); E.sel = { panel: si.pn.id, img: c.id }; E.changed(); E.refreshSide(); return true; }
    }
    return false;
  }

  // ------------------------------------------------------------------ overlay
  function overlay(ctx) {
    const z = E.view.z;
    const si = selImg();
    if (si?.im) {
      // the part of the image hidden by the stencil, faintly, so it can be placed with care
      ctx.save();
      ctx.beginPath(); ctx.rect(-1e5, -1e5, 2e5, 2e5);
      si.pn.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath();
      ctx.clip('evenodd');
      drawImg(ctx, project, si.im, 0.28);
      ctx.restore();
      const cs = imgCorners(si.im), knob = rotKnob(si.im);
      ctx.save(); ctx.strokeStyle = '#ff3d9a'; ctx.lineWidth = 1.5 / z; tracePath(ctx, cs); ctx.stroke();
      const top = { x: (cs[0].x + cs[1].x) / 2, y: (cs[0].y + cs[1].y) / 2 };
      ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(knob.x, knob.y); ctx.stroke();
      ctx.fillStyle = '#fff';
      for (const c of cs) { const r = E.hr * 0.7; ctx.fillRect(c.x - r, c.y - r, 2 * r, 2 * r); ctx.strokeRect(c.x - r, c.y - r, 2 * r, 2 * r); }
      ctx.beginPath(); ctx.arc(knob.x, knob.y, E.hr * 0.75, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    const selPn = E.panel(E.sel?.panel);
    for (const pn of [selPn, hoverPanel]) if (pn) { ctx.save(); ctx.strokeStyle = pn === hoverPanel ? '#ff3d9a' : 'rgba(255,61,154,.8)'; ctx.lineWidth = (pn === hoverPanel ? 5 : 2.5) / z; tracePath(ctx, pn.pts); ctx.stroke(); ctx.restore(); }
    const sb = selBubble();
    if (sb) {
      const B = groupBounds(sb.g);
      ctx.save(); ctx.strokeStyle = 'rgba(255,61,154,.7)'; ctx.lineWidth = 1 / z; ctx.setLineDash([6 / z, 4 / z]); ctx.strokeRect(B.x, B.y, B.w, B.h); ctx.restore();
      for (const b of sb.g.bubbles) {
        const bd = body(b), on = b === sb.b;
        ctx.save(); ctx.translate(b.x, b.y); ctx.strokeStyle = on ? '#ff3d9a' : 'rgba(255,61,154,.45)'; ctx.lineWidth = (on ? 1.5 : 1) / z; ctx.setLineDash([4 / z, 4 / z]);
        ctx.strokeRect(-bd.core.w / 2, -bd.core.h / 2, bd.core.w, bd.core.h);
        if (on) { // the text block plus the minimum padding: the bubble can't get smaller than this
          ctx.strokeStyle = 'rgba(80,140,255,.55)'; ctx.setLineDash([2 / z, 3 / z]);
          ctx.strokeRect(-bd.L.w / 2, -bd.L.h / 2, bd.L.w, bd.L.h);
        }
        ctx.restore();
      }
      drawHandles(ctx, groupHandles(sb.g, sb.b));
      if (sb.g.place === 'below') { const pn = groupPanel(page, sb.g); if (pn) { ctx.save(); ctx.strokeStyle = 'rgba(80,140,255,.9)'; ctx.lineWidth = 2 / z; ctx.setLineDash([6 / z, 4 / z]); tracePath(ctx, pn.pts); ctx.stroke(); ctx.restore(); } }
    }
  }

  function drawHandles(ctx, list) {
    const z = E.view.z, r = E.hr * 0.75;
    for (const hd of list) {
      const { x, y } = hd.p;
      ctx.save(); ctx.lineWidth = 2 / z;
      if (hd.kind === 'tail') { ctx.fillStyle = '#ff3d9a'; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (hd.kind === 'tailroot' || hd.kind === 'anchor') {
        const set = hd.kind === 'tailroot' ? !!hd.b.tail.root : !!(hd.end === 'a' ? hd.ln.ra : hd.ln.rb);
        ctx.fillStyle = set ? '#ffc21a' : 'rgba(255,194,26,.45)'; ctx.strokeStyle = '#333';
        ctx.beginPath(); ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.2, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r * 1.2, y); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (hd.kind === 'resize') { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#ff3d9a'; ctx.fillRect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6); ctx.strokeRect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6); }
      else if (hd.kind === 'bend') { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#2f7bff'; ctx.beginPath(); ctx.arc(x, y, r * 0.85, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (hd.kind === 'addbend') {
        ctx.fillStyle = 'rgba(47,123,255,.85)'; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r * 0.75, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - r * 0.4, y); ctx.lineTo(x + r * 0.4, y); ctx.moveTo(x, y - r * 0.4); ctx.lineTo(x, y + r * 0.4); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------ the panel's script (from Plan)
  /** Dialogue lines → [{who, text}]. "NAME: line" keeps the name apart; anything else is the line itself. */
  const dialogueLines = (pn) => String(pn.dialogue || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^([^:]{1,30}):\s*(.+)$/.exec(l);
    return m ? { who: m[1].trim(), text: m[2].trim() } : { who: '', text: l };
  });
  function bubbleFromLine(pn, ln, k) {
    E.commit();
    const st0 = bubbleStyle(), b0 = bounds(pn.pts), who = ln.who.toUpperCase();
    if (who === 'CAPTION' || who === 'CAP') st0.shape = 'rect';
    if (who === 'SFX') { st0.shape = 'burst'; st0.font = 'Bangers'; }
    // stack the bubbles down the panel in reading order
    const used = page.groups.filter((g) => g.fromPanel === pn.id).length;
    const x = b0.x + b0.w * (project.settings.rtl ? 0.62 : 0.38), y = b0.y + Math.min(b0.h * 0.2, 260) + used * Math.min(b0.h * 0.22, 240);
    const b = newBubble(x, y, st0, ln.text);
    if (st0.shape === 'rect') b.tail.on = false;
    const g = newGroup(b, st0, prefs.place);
    g.fromPanel = pn.id;
    if (g.place === 'below') g.panel = pn.id;
    page.groups.push(g);
    if (page.status === 'plan' || page.status === 'art') page.status = 'letter';
    E.sel = { group: g.id, bubble: b.id };
    E.changed(); E.refreshSide();
    void k;
  }
  function scriptRef(pn) {
    const shot = SHOTS.find(([c]) => c === pn.shot);
    const lines = dialogueLines(pn);
    if (!pn.notes && !lines.length && !shot) return h('div.small.muted', 'Nothing written for this panel yet (Plan → panel descriptions).');
    return h('div.script-ref',
      shot ? h('div', h('b', shot[1])) : null,
      pn.notes ? h('div', pn.notes) : null,
      lines.length ? h('div.col', { style: { gap: '3px', marginTop: '4px' } }, ...lines.map((ln, k) => {
        const placed = page.groups.some((g) => g.bubbles.some((b) => b.text.trim() === ln.text));
        return h('div.row', { style: { alignItems: 'flex-start', gap: '6px' } },
          h('button.icon-btn.sm', { title: placed ? 'Already on the page — add it again' : 'Put this line in a speech bubble', style: placed ? { opacity: 0.5 } : null, on: { click: () => bubbleFromLine(pn, ln, k) } }, '💬'),
          h('span', ln.who ? h('b', ln.who + ': ') : null, ln.text));
      })) : null);
  }

  // ------------------------------------------------------------------ side panel
  function propsSide(el) {
    const sb = selBubble(), si = selImg(), selPn = E.panel(E.sel?.panel);
    if (sb?.b) return bubbleSide(el, sb.g, sb.b);
    const pn = si?.pn || selPn;
    if (pn) {
      const n = page.panels.indexOf(pn) + 1;
      el.append(h('div.section', h('div.label', `Panel ${n}`),
        scriptRef(pn),
        h('div.row.wrap', h('button.btn.small', { on: { click: () => openPicker(pn) } }, '＋ Add image'),
          h('button.btn.small', { title: 'New speech bubble in this panel (T, then click)', on: { click: () => E.setTool('bubble') } }, '💬 Bubble')),
        colorField('Panel background', pn.color || project.settings.panelColor, (v, end) => { if (end) E.commit(); pn.color = v; E.changed(); })));
      if (si?.im) imageSide(el, si.pn, si.im);
      if (pn.imgs.length) {
        el.append(h('div.section', h('div.label', 'Images in this panel (top first)'),
          ...[...pn.imgs].reverse().map((im) => {
            const a = project.assets[im.asset], img = h('img');
            thumbUrl(im.asset).then((u) => { img.src = u; });
            const i = pn.imgs.indexOf(im);
            return h('div.layer-row' + (si?.im === im ? '.sel' : ''), { on: { click: () => { E.sel = { panel: pn.id, img: im.id }; E.refreshSide(); E.redraw(); } } },
              img, h('span.nm', a?.name || 'image'),
              h('button.icon-btn.sm', { title: 'Bring forward', disabled: i === pn.imgs.length - 1, on: { click: (e) => { e.stopPropagation(); E.commit(); pn.imgs.splice(i, 1); pn.imgs.splice(i + 1, 0, im); E.changed(); E.refreshSide(); } } }, '▲'),
              h('button.icon-btn.sm', { title: 'Send backward', disabled: i === 0, on: { click: (e) => { e.stopPropagation(); E.commit(); pn.imgs.splice(i, 1); pn.imgs.splice(i - 1, 0, im); E.changed(); E.refreshSide(); } } }, '▼'));
          })));
      }
    } else {
      el.append(h('div.section', h('div.label', 'Page'),
        h('div.row', h('span.small.muted', 'Status'), selectEl(STATUSES, page.status, (v) => { page.status = v; app.save(); }, 'Page status')),
        h('p.small.muted', { style: { margin: 0 } }, 'Click a panel, then add an image, or drag images from the library onto panels. Double-click an empty panel to choose an image. Images stay inside their panel; the hidden part shows faintly while selected.'),
        h('p.small.muted', { style: { margin: 0 } }, 'Speech bubbles: press T (or 💬) and click. C chains another bubble to the selected one.')));
      const notes = page.panels.map((pn, i) => (pn.notes || pn.dialogue || pn.shot) ? h('div.row', { style: { alignItems: 'flex-start' } }, h('span.badge', i + 1), h('div.grow', scriptRef(pn))) : null).filter(Boolean);
      if (notes.length) el.append(h('div.section', h('div.label', 'Script for this page'), ...notes));
    }
    if (page.groups.length) {
      el.append(h('div.section', h('div.label', 'Bubbles on this page'), ...page.groups.map((g, gi) => h('div.layer-row' + (sb?.g === g ? '.sel' : ''), { on: { click: () => { E.sel = { group: g.id, bubble: g.bubbles[0].id }; E.refreshSide(); E.redraw(); } } },
        h('span.badge', g.place === 'below' ? 'under' : 'over'), h('span.nm', g.bubbles.map((b) => b.text).join(' / ') || '(empty)'), h('span.small.muted', g.bubbles.length > 1 ? `${g.bubbles.length} linked` : ''),
        void gi))));
    }
  }
  // ------------------------------------------------------------------ right side: Lettering · Properties
  let tab = lsGet('comix.asmTab', 'letter');
  const setTab = (t) => { tab = t; lsSet('comix.asmTab', t); E.refreshSide(); };
  const lineDone = (ln) => { const t = ln.text.trim().toLowerCase(); for (const g of page.groups) for (const b of g.bubbles) if (b.text.trim().toLowerCase() === t) return { g, b }; return null; };
  function lettering() {
    let total = 0, placed = 0;
    for (const pn of page.panels) for (const ln of dialogueLines(pn)) { total++; if (lineDone(ln)) placed++; }
    return { total, placed };
  }
  function side(el, bar) {
    const L = lettering();
    const t = (id, label) => h('button.side-tab' + (tab === id ? '.on' : ''), { role: 'tab', 'aria-selected': tab === id ? 'true' : 'false', on: { click: () => setTab(id) } }, label);
    bar.append(t('letter', L.total ? `Lettering · ${L.placed}/${L.total}` : 'Lettering'), t('props', 'Properties'));
    buildLayers();
    if (tab === 'props') return propsSide(el);
    el.append(h('div.section',
      h('div.row', h('b.grow', 'Lettering'), h('span.small.muted', L.total ? `${L.placed} of ${L.total} lines placed` : 'No dialogue planned for this page')),
      h('div.progress', h('div', { style: { width: (L.total ? (L.placed / L.total) * 100 : 0) + '%' } }))));
    page.panels.forEach((pn, i) => {
      const lines = dialogueLines(pn), shot = pn.shot ? ' · ' + (SHOTS.find(([c]) => c === pn.shot)?.[1] || pn.shot) : '';
      const box = h('div.letter-panel', h('div.label', `Panel ${i + 1}${shot}`));
      if (!lines.length) box.append(h('div.small.muted', pn.notes ? pn.notes.split('\n')[0] : 'No dialogue.'));
      lines.forEach((ln, k) => {
        const done = lineDone(ln);
        box.append(h('div.letter-line' + (done ? '.done' : ''),
          h('span.grow', ln.who ? h('b', ln.who + ': ') : null, ln.text),
          done ? h('button.btn.small.placed', { title: 'Select this bubble', on: { click: () => { E.sel = { group: done.g.id, bubble: done.b.id }; E.refreshSide(); E.redraw(); } } }, 'Placed')
            : h('button.btn.small.primary', { title: 'Put this line in a speech bubble on panel ' + (i + 1), on: { click: () => bubbleFromLine(pn, ln, k) } }, 'Place')));
      });
      el.append(box);
    });
    el.append(h('p.small.muted', { style: { margin: '0 2px' } }, 'Lines come from the dialogue you wrote in Plan or Script. CAPTION lines become caption boxes, SFX lines bursts.'));
  }

  // ------------------------------------------------------------------ left side: Layers · Images
  let leftTab = lsGet('comix.asmLeft', 'layers');
  const layersBody = h('div.layers');
  const leftTabs = h('div.side-tabs');
  const leftPane = h('div.library', leftTabs, layersBody, library, atPane);
  if (leftTab === 'atelier' && !atelier.supported()) leftTab = 'images';
  const buildLeftCount = () => { const b = leftTabs.querySelector('[data-tab="images"]'); if (b) b.textContent = `Images · ${Object.keys(project.assets).length}`; };
  function buildLeft() {
    leftTabs.replaceChildren(
      h('button.side-tab' + (leftTab === 'layers' ? '.on' : ''), { on: { click: () => { leftTab = 'layers'; lsSet('comix.asmLeft', leftTab); buildLeft(); } } }, 'Layers'),
      h('button.side-tab' + (leftTab === 'images' ? '.on' : ''), { dataset: { tab: 'images' }, on: { click: () => { leftTab = 'images'; lsSet('comix.asmLeft', leftTab); buildLeft(); } } }, `Images · ${Object.keys(project.assets).length}`),
      atelier.supported() ? h('button.side-tab' + (leftTab === 'atelier' ? '.on' : ''), { title: 'Images from AI Atelier, by project and status', on: { click: () => { leftTab = 'atelier'; lsSet('comix.asmLeft', leftTab); buildLeft(); } } }, '🗂️ Atelier') : null);
    layersBody.classList.toggle('hidden', leftTab !== 'layers');
    library.classList.toggle('hidden', leftTab !== 'images');
    atPane.classList.toggle('hidden', leftTab !== 'atelier');
    if (leftTab === 'layers') buildLayers(); else if (leftTab === 'atelier') buildAtelier(); else buildLibrary();
  }
  /** Which panel a group shows in: its own (under the stencil) or the one its first bubble sits over. */
  const groupHome = (g) => groupPanel(page, g) || (g.bubbles[0] && E.panelAt({ x: g.bubbles[0].x, y: g.bubbles[0].y })) || null;
  let dragRow = null;
  function buildLayers() {
    if (leftTab !== 'layers') return;
    const sb = selBubble(), si = selImg(), selPn = E.panel(E.sel?.panel);
    const rows = [];
    const row = (cls, kids, onClick, dnd) => {
      const r = h('div.layer-row' + cls, { on: { click: onClick }, draggable: !!dnd }, ...kids);
      if (dnd) {
        r.addEventListener('dragstart', (e) => { dragRow = dnd; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-comix-layer', '1'); });
        r.addEventListener('dragover', (e) => { if (dragRow && dragRow.list === dnd.list) { e.preventDefault(); r.classList.add('drop'); } });
        r.addEventListener('dragleave', () => r.classList.remove('drop'));
        r.addEventListener('drop', (e) => { e.preventDefault(); r.classList.remove('drop'); if (!dragRow || dragRow.list !== dnd.list || dragRow.item === dnd.item) return; E.commit(); const L = dnd.list, from = L.indexOf(dragRow.item); L.splice(from, 1); L.splice(L.indexOf(dnd.item) + (from <= L.indexOf(dnd.item) ? 1 : 0), 0, dragRow.item); dragRow = null; E.changed(); E.refreshSide(); });
      }
      rows.push(r);
    };
    const groupRow = (g) => row((sb?.g === g ? '.sel' : '') + '.child', [h('span.lr-mark.bubble', g.bubbles[0]?.shape === 'rect' ? 'T' : 'B'), h('span.nm', g.bubbles.map((b) => b.text).join(' / ') || '(empty bubble)'), h('span.lr-meta', g.place === 'below' ? 'under' : 'over')],
      () => { E.sel = { group: g.id, bubble: g.bubbles[0].id }; E.refreshSide(); E.redraw(); }, { list: page.groups, item: g });
    page.panels.forEach((pn, i) => {
      row(selPn === pn && !si && !sb ? '.sel' : '', [h('span.lr-mark.panel', i + 1), h('b.nm', `Panel ${i + 1}${pn.shot ? ' · ' + pn.shot : ''}`)], () => { E.sel = { panel: pn.id }; E.refreshSide(); E.redraw(); });
      for (const g of page.groups.filter((x) => groupHome(x) === pn).reverse()) groupRow(g);
      for (const im of [...pn.imgs].reverse()) {
        const a = project.assets[im.asset], img = h('img', { alt: '' });
        thumbUrl(im.asset).then((u) => { img.src = u; });
        row((si?.im === im ? '.sel' : '') + '.child', [h('span.lr-mark', img), h('span.nm', a?.name || 'image'), h('span.lr-meta', Math.round(im.s * 100) + '%')],
          () => { E.sel = { panel: pn.id, img: im.id }; E.refreshSide(); E.redraw(); }, { list: pn.imgs, item: im });
      }
    });
    const loose = page.groups.filter((g) => !groupHome(g));
    if (loose.length) { rows.push(h('div.label', { style: { padding: '8px 6px 2px' } }, 'On the page')); loose.reverse().forEach(groupRow); }
    layersBody.replaceChildren(...rows, h('p.small.muted', { style: { padding: '6px' } }, 'Drag rows to restack. Images stay inside their panel.'));
  }

  // ------------------------------------------------------------------ floating inspector at the selection
  function float(el) {
    const sb = selBubble(), si = selImg(), pn = E.panel(E.sel?.panel);
    const fb = (content, title, fn, on = false, extra = '') => h('button.fb' + (on ? '.on' : '') + extra, { title, 'aria-label': title, on: { click: fn } }, content);
    if (sb?.b) {
      const { g, b } = sb;
      const set = (fn) => { E.commit(); fn(); rememberStyle(b, g); E.changed(); E.refreshSide(); };
      const shapes = [['oval', 'oval'], ['round', 'box'], ['cloud', 'cloud'], ['burst', 'burst'], ['whisper', 'whisper'], ['rect', 'caption']];
      el.append(...shapes.map(([id, ic]) => fb(icon(ic), SHAPES.find((x) => x[0] === id)[2], () => set(() => { b.shape = id; if (id === 'rect' && b.tail.x == null) b.tail.on = false; }), b.shape === id)),
        h('span.fb-sep'),
        fb('−', 'Smaller text', () => set(() => { b.size = Math.max(8, b.size - 2); })), h('span.fb-val', `${b.font} · ${b.size}`), fb('+', 'Bigger text', () => set(() => { b.size = Math.min(300, b.size + 2); })),
        fb(h('b', 'B'), 'Bold', () => set(() => { b.bold = !b.bold; }), b.bold),
        h('span.fb-sep'),
        fb(g.place === 'below' ? 'Under stencil' : 'Over panels', 'Over the panels, or under the panel stencil (clipped by its panel)', () => { E.commit(); g.place = g.place === 'below' ? 'above' : 'below'; prefs.place = g.place; savePrefs(); if (g.place === 'below' && !groupPanel(page, g)) { const p0 = E.panelAt({ x: b.x, y: b.y }) || page.panels[0]; g.panel = p0?.id || null; } E.changed(); E.refreshSide(); }, false, '.text'),
        fb(icon('chain'), 'Chain the next bubble (C)', () => chainBubble()),
        fb(icon('text'), 'Edit text (Enter)', () => startEdit(g, b)),
        fb(icon('trash'), 'Delete bubble (Del)', () => deleteBubble(g, b), false, '.danger'));
      return true;
    }
    if (si?.im) {
      const im = si.im, set = (fn) => { E.commit(); fn(); E.changed(); E.refreshSide(); };
      el.append(h('span.fb-title', project.assets[im.asset]?.name || 'Image'),
        fb(icon('fill'), 'Fill the panel', () => set(() => fitInto(im, si.pn, 'cover'))), fb(icon('fit'), 'Fit inside the panel', () => set(() => fitInto(im, si.pn, 'contain'))),
        fb(icon('flip'), 'Mirror (F)', () => set(() => { im.flip = !im.flip; }), im.flip),
        fb(icon('rot'), 'Straighten', () => set(() => { im.rot = 0; })),
        h('span.fb-val', Math.round(im.s * 100) + '%'),
        fb(icon('trash'), 'Remove from the panel (Del)', () => { E.commit(); si.pn.imgs = si.pn.imgs.filter((x) => x !== im); E.sel = { panel: si.pn.id }; E.changed(); E.refreshSide(); buildLibrary(); }, false, '.danger'));
      return true;
    }
    if (pn) {
      el.append(h('span.fb-title', `Panel ${page.panels.indexOf(pn) + 1}`),
        fb('＋ Image', 'Choose an image for this panel', () => openPicker(pn), false, '.text'),
        fb('Bubble', 'New speech bubble: then click where it goes (T)', () => E.setTool('bubble'), false, '.text'));
      return true;
    }
    return false;
  }
  function floatAnchor() {
    if (drag || editor) return null;
    const sb = selBubble(), si = selImg(), pn = E.panel(E.sel?.panel);
    if (sb?.b) { const c = coreCorners(sb.b); return { x: c[0].x, y: c[0].y, w: c[2].x - c[0].x, h: c[2].y - c[0].y }; }
    if (si?.pn || pn) return bounds((si?.pn || pn).pts);
    return null;
  }
  function chips() {
    const L = lettering();
    return L.total ? [h('button.chip' + (L.placed === L.total ? '.on' : ''), { title: 'Lettering progress', on: { click: () => { setTab('letter'); E.showPane('right'); } } }, `${L.placed}/${L.total} lines placed`)] : [];
  }

  function imageSide(el, pn, im) {
    const a = project.assets[im.asset];
    const ch = (key, fn) => (v, end) => { E.commit(key); fn(v); E.changed(); if (end) E.refreshSide(); };
    el.append(h('div.section', h('div.label', 'Image'),
      h('div.small.muted', `${a?.name || ''} · ${a?.w} × ${a?.h} · shown at ${Math.round(im.s * 100)}%`),
      h('div.row.wrap',
        h('button.btn.small', { title: 'Cover the whole panel', on: { click: () => { E.commit(); fitInto(im, pn, 'cover'); E.changed(); E.refreshSide(); } } }, '⬛ Fill panel'),
        h('button.btn.small', { title: 'Fit inside the panel', on: { click: () => { E.commit(); fitInto(im, pn, 'contain'); E.changed(); E.refreshSide(); } } }, '▣ Fit'),
        h('button.btn.small', { title: 'Show at 100%', on: { click: () => { E.commit(); im.s = 1; E.changed(); E.refreshSide(); } } }, '1:1'),
        h('button.btn.small', { title: 'Mirror (F)', on: { click: () => { E.commit(); im.flip = !im.flip; E.changed(); } } }, '⇋ Flip'),
        h('button.btn.small', { title: 'Straighten', on: { click: () => { E.commit(); im.rot = 0; E.changed(); E.refreshSide(); } } }, '⟲ 0°')),
      slider('Scale', 5, 400, 1, Math.round(im.s * 100), ch('scale', (v) => { im.s = v / 100; }), (v) => v + '%'),
      slider('Rotate', -180, 180, 1, Math.round(((im.rot || 0) * 180) / Math.PI), ch('rot', (v) => { im.rot = (v * Math.PI) / 180; }), (v) => v + '°'),
      slider('Opacity', 5, 100, 1, Math.round((im.opacity ?? 1) * 100), ch('op', (v) => { im.opacity = v / 100; }), (v) => v + '%'),
      h('div.row.wrap',
        selectEl([['', 'Move to panel…'], ...page.panels.filter((x) => x !== pn).map((x) => [x.id, 'Panel ' + (page.panels.indexOf(x) + 1)])], '', (id) => { const to = E.panel(id); if (!to) return; E.commit(); pn.imgs = pn.imgs.filter((x) => x !== im); const c0 = centroid(pn.pts), c1 = centroid(to.pts); im.x += c1.x - c0.x; im.y += c1.y - c0.y; to.imgs.push(im); E.sel = { panel: to.id, img: im.id }; E.changed(); E.refreshSide(); }),
        h('button.btn.small.danger', { on: { click: () => { E.commit(); pn.imgs = pn.imgs.filter((x) => x !== im); E.sel = { panel: pn.id }; E.changed(); E.refreshSide(); buildLibrary(); } } }, '🗑 Remove')),
      h('p.small.muted', { style: { margin: 0 } }, 'Drag to move, corners to scale, the round knob to rotate (Shift: 15° steps). [ ] rotate by 1°.')));
  }
  function bubbleSide(el, g, b) {
    const ch = (key, fn, refresh = false) => (v, end) => { E.commit(key); fn(v); rememberStyle(b, g); E.changed(); if (end || refresh) E.refreshSide(); };
    const idx = g.bubbles.indexOf(b) + 1;
    // group
    const panels = page.panels.map((pn, i) => [pn.id, 'Panel ' + (i + 1)]);
    el.append(h('div.section', h('div.label', g.bubbles.length > 1 ? `Bubble group · ${g.bubbles.length} bubbles` : 'Bubble'),
      h('div.row.wrap', h('span.small.muted', 'Layer'),
        seg([['above', 'Over the panels'], ['below', 'Under the stencil']], g.place, (v) => {
          E.commit(); g.place = v; prefs.place = v; savePrefs();
          if (v === 'below' && !groupPanel(page, g)) { const pn = E.panelAt({ x: g.bubbles[0].x, y: g.bubbles[0].y }) || page.panels[0]; g.panel = pn?.id || null; }
          E.changed(); E.refreshSide();
        })),
      g.place === 'below' ? h('div.col', { style: { gap: '6px' } },
        h('div.row', h('span.small.muted', 'Inside'), selectEl(panels, g.panel || '', (id) => { E.commit(); g.panel = id; E.changed(); E.refreshSide(); })),
        switchEl('Edge meets the panel border', g.match, (v) => { E.commit(); g.match = v; E.changed(); }, 'Where the panel cuts the bubble off, the bubble gets its own outline right at the border instead of sliding under it')) : null,
      h('div.row.wrap', colorField('Fill', g.fill, ch('gfill', (v) => { g.fill = v; })), colorField('Outline', g.stroke, ch('gstroke', (v) => { g.stroke = v; }))),
      slider('Outline', 0, 20, 0.5, g.strokeW, ch('gsw', (v) => { g.strokeW = v; }), (v) => v + 'px'),
      g.links.length ? h('div.col', { style: { gap: '4px' } }, h('div.label', 'Links'), ...g.links.map((ln) => {
        const ia = g.bubbles.findIndex((x) => x.id === ln.a) + 1, ib = g.bubbles.findIndex((x) => x.id === ln.b) + 1;
        const shaped = (ln.pts || []).length || ln.ra || ln.rb;
        return h('div.row.wrap', h('span.small', `${ia} → ${ib}`), seg([['trail', 'Trail'], ['merge', 'Merge']], ln.type, (v) => { E.commit(); ln.type = v; prefs.link = v; savePrefs(); E.changed(); }),
          h('button.icon-btn.sm', { title: `Add a bend point (up to ${MAX_BENDS})`, disabled: (ln.pts || []).length >= MAX_BENDS, on: { click: () => { const geo = linkGeometry(g, ln); if (!geo) return; const ins = bendInsertPoint(geo); E.commit(); ln.pts = ln.pts || []; ln.pts.splice(ins.at, 0, pointToUv(geo.A, geo.B, ins.p)); E.changed(); E.refreshSide(); } } }, '＋'),
          h('button.icon-btn.sm', { title: 'Straight again: remove bend points and reset where it meets the bubbles', disabled: !shaped, on: { click: () => { E.commit(); ln.pts = []; ln.ra = null; ln.rb = null; E.changed(); E.refreshSide(); } } }, '↺'),
          h('button.icon-btn.sm', { title: 'Unlink: the second bubble becomes its own group', on: { click: () => unlink(g, ln) } }, '✂'));
      })) : null,
      h('div.row.wrap',
        h('button.btn.small', { title: 'Add the next bubble of this speaker, joined by a trail (C)', on: { click: () => chainBubble('trail') } }, '⛓ Chain (trail)'),
        h('button.btn.small', { title: 'Add the next bubble, merged into this one', on: { click: () => chainBubble('merge') } }, '⚭ Chain (merged)'))));
    // this bubble
    el.append(h('div.section', h('div.label', g.bubbles.length > 1 ? `Bubble ${idx}` : 'Text'),
      h('textarea.input', { value: b.text, dataset: { key: 'btext-' + b.id }, placeholder: 'What they say…', on: { input: (e) => { E.commit('text-' + b.id); b.text = e.target.value; E.changed(); }, focus: () => { E.commit('text-' + b.id); } } }),
      h('div.shape-btns', ...SHAPES.map(([id, ic, t]) => h('button.icon-btn' + (b.shape === id ? '.on' : ''), { title: t, on: { click: () => { E.commit(); b.shape = id; if (id === 'rect' && b.tail.x == null) b.tail.on = false; rememberStyle(b, g); E.changed(); E.refreshSide(); } } }, ic))),
      h('div.row.wrap', selectEl(FONTS.map((f) => [f, f]).concat(FONTS.includes(b.font) ? [] : [[b.font, b.font]]), b.font, (v) => { E.commit(); b.font = v; rememberStyle(b, g); E.changed(); }, 'Font'),
        h('button.btn.small', { title: 'Use any font installed on this computer', on: { click: async () => { const { prompt } = await import('./util.js'); const f = await prompt('Font name', b.font, 'Type the name of any font installed on your system, e.g. "Anime Ace 2.0 BB".'); if (f) { E.commit(); b.font = f; rememberStyle(b, g); E.changed(); E.refreshSide(); } } } }, 'Other…')),
      slider('Size', 10, 200, 1, b.size, ch('size', (v) => { b.size = v; })),
      h('div.row.wrap',
        h('button.btn.small' + (b.bold ? '.on' : ''), { on: { click: () => { E.commit(); b.bold = !b.bold; rememberStyle(b, g); E.changed(); E.refreshSide(); } } }, h('b', 'B')),
        h('button.btn.small' + (b.italic ? '.on' : ''), { on: { click: () => { E.commit(); b.italic = !b.italic; rememberStyle(b, g); E.changed(); E.refreshSide(); } } }, h('i', 'I')),
        seg([['center', 'Centre'], ['left', 'Left']], b.align, (v) => { E.commit(); b.align = v; E.changed(); }),
        colorField('Text', b.color, ch('bcolor', (v) => { b.color = v; }))),
      slider('Min. padding', 0, 2, 0.05, b.pad, ch('pad', (v) => { b.pad = v; }), (v) => v.toFixed(2)),
      h('div.row.wrap', h('span.small.muted', b.w ? `Size ${Math.round(body(b).core.w)} × ${Math.round(body(b).core.h)} px` : 'Size: automatic'),
        b.w ? h('button.btn.small', { title: 'Let the bubble fit its text again (or double-click a corner)', on: { click: () => { E.commit(); b.w = null; b.h = null; E.changed(); E.refreshSide(); } } }, '↺ Auto size') : null),
      h('div.label', 'Tail'),
      h('div.row.wrap', switchEl('Tail', b.tail.on, (v) => { E.commit(); b.tail.on = v; E.changed(); E.refreshSide(); }),
        h('button.btn.small', { title: 'Back to the default tail, sized to the bubble', on: { click: () => { E.commit(); b.tail = { on: true, x: null, y: null, w: 1, curve: 0.2, root: null, side: b.tail.side || 1 }; E.changed(); E.refreshSide(); } } }, '↺ Default'),
        b.tail.root ? h('button.btn.small', { title: 'Let the tail leave the bubble at its automatic spot again (or double-click the yellow diamond)', on: { click: () => { E.commit(); b.tail.root = null; E.changed(); E.refreshSide(); } } }, '↺ Start point') : null),
      b.tail.on ? slider('Width', 0.2, 3, 0.05, b.tail.w ?? 1, ch('tw', (v) => { b.tail.w = v; }), (v) => '×' + v.toFixed(2)) : null,
      b.tail.on && b.shape !== 'cloud' ? slider('Curve', -1, 1, 0.05, b.tail.curve ?? 0.2, ch('tc', (v) => { b.tail.curve = v; }), (v) => v.toFixed(2)) : null,
      h('p.small.muted', { style: { margin: 0 } }, 'Corners: resize (the text rewraps; it never gets closer to the edge than the minimum padding). Pink dot: aim the tail. Yellow diamond: where the tail or a link leaves the bubble. Blue ＋ on a link: add a bend point (or double-click the link); drag bend points to shape it. Double-click a handle to reset it. Double-click the bubble to type; Shift-drag moves the whole group.'),
      h('div.row.wrap', h('button.btn.small.danger', { on: { click: () => deleteBubble(g, b) } }, '🗑 Delete bubble'),
        g.bubbles.length > 1 ? h('button.btn.small.danger', { on: { click: () => { E.commit(); page.groups = page.groups.filter((x) => x !== g); E.sel = null; E.changed(); E.refreshSide(); } } }, '🗑 Whole group') : null)));
  }
  function unlink(g, ln) {
    E.commit();
    g.links = g.links.filter((l) => l !== ln);
    // split the group into connected parts
    const parts = [], seen = new Set();
    for (const b of g.bubbles) {
      if (seen.has(b.id)) continue;
      const comp = new Set([b.id]), stack = [b.id];
      while (stack.length) { const id = stack.pop(); for (const l of g.links) for (const [x, y] of [[l.a, l.b], [l.b, l.a]]) if (x === id && !comp.has(y)) { comp.add(y); stack.push(y); } }
      comp.forEach((id) => seen.add(id)); parts.push(comp);
    }
    if (parts.length > 1) {
      const at = page.groups.indexOf(g);
      const made = parts.slice(1).map((comp) => ({ ...clone({ ...g, bubbles: [], links: [] }), id: uid('bg'), bubbles: g.bubbles.filter((b) => comp.has(b.id)), links: g.links.filter((l) => comp.has(l.a)) }));
      g.bubbles = g.bubbles.filter((b) => parts[0].has(b.id)); g.links = g.links.filter((l) => parts[0].has(l.a));
      page.groups.splice(at + 1, 0, ...made);
    }
    E.changed(); E.refreshSide();
  }

  return {
    tools: () => [
      { id: 'select', icon: '➚', title: 'Select & move (V)' },
      { id: 'bubble', icon: '💬', title: 'Speech bubble (T): click on the page' },
      { icon: '⛓', title: 'Chain a bubble to the selected one (C)', action: () => chainBubble() },
      '-',
      { icon: '🖼', title: 'Add images (I)', action: pickImages },
    ],
    enter() {
      E.left.replaceChildren(leftPane); buildLeft();
      st.addEventListener('dragover', onDragOver); st.addEventListener('drop', onDrop); st.addEventListener('dragleave', onDragLeave);
      addEventListener('paste', onPaste);
      E.setHint('Assemble: drag images from the library onto panels. T for a speech bubble. Tab → Plan.'); setTimeout(() => E.setHint(''), 6000);
    },
    leave() {
      endEdit();
      E.left.replaceChildren();
      st.removeEventListener('dragover', onDragOver); st.removeEventListener('drop', onDrop); st.removeEventListener('dragleave', onDragLeave);
      removeEventListener('paste', onPaste);
      for (const pr of urls.values()) pr.then((u) => u && URL.revokeObjectURL(u));
      urls.clear();
    },
    toolChanged() { E.setHint(E.tool === 'bubble' ? 'Click where the bubble should go, then type. Esc or Ctrl+Enter finishes.' : ''); },
    viewChanged() { if (editor) editor.place(); },
    cancel() { drag = null; E.redraw(); },
    float, floatAnchor, chips,
    down, move, up, dbl, hover: hoverAt, key, overlay, side,
  };
}
void imageOf; void bounds; void state;
