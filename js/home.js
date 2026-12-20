// Home (all projects) and project (all pages) views, plus project and app settings dialogs.

import { app } from './app.js';
import { listProjects, newProject, newPage, deleteProject, renameProject, saveProject, PAGE_SIZES, STATUSES, isDesktop, onImageLoaded, normalize } from './store.js';
import { renderThumb } from './render.js';
import { PRESETS, applyCells, userLayouts, userLayoutPolys } from './layouts.js';
import { h, modal, prompt, confirm, toast, numField, switchEl, select, colorField, seg, clone, uid, fmtDate } from './util.js';
import { THEMES, activeTheme, pickTheme, drawBackdrop } from './themes.js';
import { state, setSettings } from './state.js';
import { exportDialog } from './export.js';
import { newPanel } from './store.js';

// ------------------------------------------------------------------ home

export async function homeView() {
  const el = h('div.view');
  const grid = h('div.grid');
  el.append(h('div.row', h('div.grow', h('h1', 'Your comics'), h('div.muted.small', isDesktop ? 'Each project is a folder in your projects folder.' : 'Projects are stored in this browser.')),
    isDesktop ? h('button.btn', { on: { click: () => window.desktop.openProjectsDir() } }, '📂 Projects folder') : null,
    h('button.btn.primary', { on: { click: createProject } }, '＋ New comic')), h('h2', 'Projects'), grid);
  const list = await listProjects();
  grid.append(h('div.tile.new', { on: { click: createProject } }, h('div.plus', '＋'), 'New comic'));
  for (const p of list) {
    const thumb = h('div.thumb');
    const first = p.pages.find((x) => x.panels.some((pn) => pn.imgs.length) || x.groups.length) || p.pages[0];
    if (first) { const draw = () => thumb.replaceChildren(renderThumb(p, first, 240)); draw(); const off = onImageLoaded(draw); el._off = [...(el._off || []), off]; }
    const done = p.pages.filter((x) => x.status === 'done').length;
    grid.append(h('div.tile', { tabindex: 0, on: { click: () => app.go('project', p), keydown: (e) => { if (e.key === 'Enter') app.go('project', p); } } },
      thumb, h('div.name', p.name),
      h('div.meta', h('span', `${p.pages.length} page${p.pages.length === 1 ? '' : 's'}`), h('span', '·'), h('span', fmtDate(p.updated))),
      h('div.progress', { title: `${done} of ${p.pages.length} pages done` }, h('div', { style: { width: (p.pages.length ? (done / p.pages.length) * 100 : 0) + '%' } })),
      h('div.menu',
        h('button.icon-btn.sm', { title: 'Rename', on: { click: async (e) => { e.stopPropagation(); const n = await prompt('Rename comic', p.name); if (n) { await renameProject(p, n); app.go('home'); } } } }, '✎'),
        h('button.icon-btn.sm', { title: 'Duplicate', on: { click: async (e) => { e.stopPropagation(); await duplicateProject(p); app.go('home'); } } }, '⧉'),
        h('button.icon-btn.sm', { title: 'Delete', on: { click: async (e) => { e.stopPropagation(); if (await confirm('Delete comic?', `"${p.name}" and all its pages${isDesktop ? ' will be moved to the trash.' : ' will be deleted.'}`)) { await deleteProject(p); app.go('home'); } } } }, '🗑'))));
  }
  if (!list.length) grid.append(h('div.empty', { style: { gridColumn: '1/-1' } }, 'No comics yet. Start one with “New comic”.'));
  return el;
}

async function duplicateProject(p) {
  if (isDesktop) { toast('Copy the project folder in your file manager to duplicate it with its images.'); window.desktop.openProjectsDir(p.id); return; }
  const q = clone(p);
  q.id = uid('pj'); q.name = p.name + ' (copy)';
  // web version: images are keyed by project, so copy them too
  const { assetBlob } = await import('./store.js');
  const { addAsset } = await import('./store.js');
  const map = {};
  q.assets = {};
  await saveProject(q);
  for (const a of Object.values(p.assets)) { const b = await assetBlob(p, a.id); if (b) map[a.id] = (await addAsset(q, a.name, b)).id; }
  for (const pg of q.pages) for (const pn of pg.panels) for (const im of pn.imgs) im.asset = map[im.asset] || im.asset;
  await saveProject(q);
}

async function createProject() {
  const name = h('input.input', { value: 'Untitled comic' });
  const D = state.settings.newComic;
  let size = PAGE_SIZES.some((x) => x[0] === D.size) ? D.size : 'comic';
  const ok = await modal('New comic', [
    h('div.label', 'Title'), name,
    h('div.label', 'Page size'), select(PAGE_SIZES.map(([id, l]) => [id, l]), size, (v) => { size = v; }),
    h('p.small.muted', `Margin ${D.margin} px · gutter ${D.linked ? D.margin : D.gutter} px · border ${D.borderW} px (your defaults for new comics, set in ☰ Settings). You can change them later in the comic’s settings.`),
  ], [{ label: 'Cancel', value: false }, { label: 'Create', primary: true, value: true }]);
  if (!ok) return;
  const [, , pageW, pageH] = PAGE_SIZES.find((s) => s[0] === size);
  const p = newProject(name.value.trim() || 'Untitled comic', { pageW, pageH, margin: D.margin, gutter: D.linked ? D.margin : D.gutter, linked: D.linked, borderW: D.borderW, guides: { cols: D.cols || 0, rows: D.rows || 0, show: true } });
  await saveProject(p);
  app.go('project', p);
}

// ------------------------------------------------------------------ project

export function projectView(p) {
  const el = h('div.view');
  const offs = [];
  el._off = offs;
  const draw = () => {
    const done = p.pages.filter((x) => x.status === 'done').length;
    const grid = h('div.grid');
    el.replaceChildren(
      h('div.row.wrap', h('div.grow',
        h('h1', { title: 'Click to rename', style: { cursor: 'text' }, on: { click: async () => { const n = await prompt('Rename comic', p.name); if (n) { await renameProject(p, n); draw(); app.refreshTop(); } } } }, p.name),
        h('div.muted.small', `${p.pages.length} pages · ${done} done · ${p.settings.pageW} × ${p.settings.pageH} px`)),
        isDesktop ? h('button.btn', { on: { click: () => window.desktop.openProjectsDir(p.id) } }, '📂 Folder') : null,
        h('button.btn', { on: { click: async () => { if (await projectSettings(p)) draw(); } } }, '⚙ Comic settings'),
        h('button.btn', { title: 'The planning script of the whole comic as Markdown', on: { click: () => scriptDialog(p) } }, '📝 Script'),
        h('button.btn', { on: { click: () => exportDialog(p) } }, '⤓ Export'),
        h('button.btn.primary', { on: { click: () => addPage(p, p.pages.length).then((ok) => ok && draw()) } }, '＋ Page')),
      h('textarea.input', { placeholder: 'Synopsis, notes, cast… (for you; also goes into CBZ exports)', value: p.description || '', style: { marginTop: '12px', minHeight: '54px' }, on: { input: (e) => { p.description = e.target.value; app.save(); } } }),
      h('h2', 'Pages'), grid);
    let dragFrom = -1;
    p.pages.forEach((pg, i) => {
      const thumb = h('div.thumb', { style: { aspectRatio: `${p.settings.pageW}/${p.settings.pageH}` } }, renderThumb(p, pg, 240));
      const stSel = select(STATUSES, pg.status, (v) => { pg.status = v; app.save(); draw(); }, 'Status');
      stSel.classList.add('status', pg.status);
      stSel.style.width = 'auto'; stSel.style.minHeight = '24px'; stSel.style.padding = '1px 6px';
      stSel.addEventListener('click', (e) => e.stopPropagation());
      const tile = h('div.tile', {
        draggable: true, tabindex: 0,
        on: {
          click: () => app.go('editor', p, pg.id),
          keydown: (e) => { if (e.key === 'Enter') app.go('editor', p, pg.id); },
          dragstart: (e) => { dragFrom = i; tile.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; },
          dragend: () => tile.classList.remove('dragging'),
          dragover: (e) => { if (dragFrom < 0) return; e.preventDefault(); const r = tile.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2; tile.classList.toggle('drop-before', !after); tile.classList.toggle('drop-after', after); },
          dragleave: () => tile.classList.remove('drop-before', 'drop-after'),
          drop: (e) => {
            e.preventDefault(); tile.classList.remove('drop-before', 'drop-after');
            if (dragFrom < 0 || dragFrom === i) return;
            const r = tile.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
            const [m] = p.pages.splice(dragFrom, 1);
            let to = i + (after ? 1 : 0); if (dragFrom < to) to--;
            p.pages.splice(to, 0, m); dragFrom = -1; app.save(); draw();
          },
        },
      },
      h('span.num', i + 1), thumb,
      h('div.name', pg.name),
      h('div.meta', stSel, h('span.grow'), `${pg.panels.length} panel${pg.panels.length === 1 ? '' : 's'}`),
      h('div.menu',
        h('button.icon-btn.sm', { title: 'Rename', on: { click: async (e) => { e.stopPropagation(); const n = await prompt('Rename page', pg.name); if (n) { pg.name = n; app.save(); draw(); } } } }, '✎'),
        h('button.icon-btn.sm', { title: 'Insert a page after this one', on: { click: async (e) => { e.stopPropagation(); if (await addPage(p, i + 1)) draw(); } } }, '＋'),
        h('button.icon-btn.sm', { title: 'Duplicate', on: { click: (e) => { e.stopPropagation(); const c = clone(pg); c.id = uid('pg'); c.name = pg.name + ' (copy)'; c.panels.forEach((x) => { x.id = uid('pn'); }); c.groups.forEach((g) => { g.id = uid('bg'); }); p.pages.splice(i + 1, 0, c); app.save(); draw(); } } }, '⧉'),
        h('button.icon-btn.sm', { title: 'Delete page', on: { click: async (e) => { e.stopPropagation(); if (await confirm('Delete page?', `"${pg.name}" will be removed from the comic. Its images stay in the image library.`)) { p.pages.splice(i, 1); app.save(); draw(); } } } }, '🗑')));
      grid.append(tile);
    });
    grid.append(h('div.tile.new', { style: { minHeight: '160px' }, on: { click: () => addPage(p, p.pages.length).then((ok) => ok && draw()) } }, h('div.plus', '＋'), 'Add page'));
  };
  draw();
  offs.push(onImageLoaded(() => el.querySelectorAll('.tile:not(.new) .thumb').forEach((t, i) => { const pg = p.pages[i]; if (pg) t.replaceChildren(renderThumb(p, pg, 240)); })));
  return el;
}

async function scriptDialog(p) {
  const { comicMarkdown, copyText } = await import('./script.js');
  const { saveText } = await import('./export.js');
  const md = comicMarkdown(p);
  const ta = h('textarea.input', { value: md, readOnly: true, style: { minHeight: '340px', fontFamily: 'var(--mono)', fontSize: '12.5px' } });
  const r = await modal('Script — ' + p.name, [h('p.small.muted', 'Every page’s notes, panel shots, descriptions and dialogue, as Markdown.'), ta],
    [{ label: 'Close', value: null }, { label: '⧉ Copy', value: 'copy' }, { label: '⤓ Save .md', primary: true, value: 'save' }], { wide: true });
  if (r === 'copy') copyText(md);
  if (r === 'save') saveText(p.name + ' - script.md', md);
}

// ------------------------------------------------------------------ layout picker

export function presetSvg(polys, W = 1, H = 1) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const bg = document.createElementNS(ns, 'rect');
  Object.entries({ width: W, height: H, fill: 'rgba(255,255,255,.9)', rx: W * 0.02 }).forEach(([k, v]) => bg.setAttribute(k, v));
  svg.append(bg);
  for (const poly of polys) {
    const pg = document.createElementNS(ns, 'polygon');
    pg.setAttribute('points', poly.map((p) => `${p.x},${p.y}`).join(' '));
    pg.setAttribute('fill', 'rgba(110,100,170,.25)'); pg.setAttribute('stroke', '#222'); pg.setAttribute('stroke-width', W * 0.012); pg.setAttribute('stroke-linejoin', 'miter');
    svg.append(pg);
  }
  return svg;
}
/** Grid of layout presets (built-in + the user's own). onPick(polys) */
export function presetGrid(project, onPick, { withBlank = false, onDelete = null } = {}) {
  const s = project.settings, grid = h('div.presets');
  for (const pr of PRESETS) {
    const polys = applyCells(pr.cells, s);
    grid.append(h('div.preset', { title: pr.name, on: { click: () => onPick(polys) } }, presetSvg(polys, s.pageW, s.pageH), pr.name));
  }
  for (const ul of userLayouts()) {
    const polys = userLayoutPolys(ul, s);
    grid.append(h('div.preset', { title: ul.name + ' (yours)', on: { click: () => onPick(polys) } }, presetSvg(polys, s.pageW, s.pageH), '★ ' + ul.name,
      onDelete ? h('button.icon-btn.sm.x', { title: 'Delete this layout', on: { click: (e) => { e.stopPropagation(); onDelete(ul); } } }, '✕') : null));
  }
  if (withBlank) grid.prepend(h('div.preset', { title: 'Empty page', on: { click: () => onPick([]) } }, presetSvg([], s.pageW, s.pageH), 'Empty'));
  return grid;
}
async function addPage(p, at) {
  let polys = null;
  const prev = p.pages[at - 1];
  const body = [h('p.small.muted', 'Pick a layout. You can reshape every panel in the planner afterwards.'),
    prev ? h('button.btn', { on: { click: () => { polys = prev.panels.map((pn) => pn.pts); document.querySelector('.modal-back .btn.primary')?.click(); } } }, `Same panels as “${prev.name}”`) : null,
    presetGrid(p, (pl) => { polys = pl; document.querySelector('.modal-back .btn.primary')?.click(); }, { withBlank: true })];
  const ok = await modal('New page', body, [{ label: 'Cancel', value: false }, { label: 'Use splash', primary: true, value: true }], { wide: true });
  if (!ok) return false;
  const pg = newPage(p);
  if (polys) pg.panels = polys.map((pts) => newPanel(clone(pts)));
  p.pages.splice(at, 0, pg);
  p.pages.forEach((x, i) => { if (/^Page \d+$/.test(x.name)) x.name = 'Page ' + (i + 1); });
  app.save();
  return true;
}

// ------------------------------------------------------------------ project settings

export async function projectSettings(p) {
  const s = clone(p.settings);
  const sizeSel = select([['', 'Custom'], ...PAGE_SIZES.map(([id, l]) => [id, l])], PAGE_SIZES.find((x) => x[2] === s.pageW && x[3] === s.pageH)?.[0] || '', (v) => {
    const f = PAGE_SIZES.find((x) => x[0] === v); if (!f) return; s.pageW = f[2]; s.pageH = f[3]; wIn.querySelector('input').value = s.pageW; hIn.querySelector('input').value = s.pageH;
  });
  const wIn = numField('W', s.pageW, (v) => { s.pageW = v; sizeSel.value = ''; }, { min: 200, max: 12000, unit: 'px' });
  const hIn = numField('H', s.pageH, (v) => { s.pageH = v; sizeSel.value = ''; }, { min: 200, max: 12000, unit: 'px' });
  const gutIn = numField('', s.linked ? s.margin : s.gutter, (v) => { s.gutter = v; }, { min: 0, max: 1000, unit: 'px' });
  gutIn.querySelector('input').disabled = s.linked;
  const marIn = numField('', s.margin, (v) => { s.margin = v; if (s.linked) { s.gutter = v; gutIn.querySelector('input').value = v; } }, { min: 0, max: 1000, unit: 'px' });
  const body = h('div.form-grid',
    h('span.lbl', 'Page size'), h('div.col', sizeSel, h('div.row', wIn, hIn)),
    h('span.lbl', 'Margin'), h('div.row', marIn, h('span.small.muted', 'panel border → page edge')),
    h('span.lbl', 'Gutter'), h('div.row', gutIn, switchEl('Same as margin', s.linked, (v) => { s.linked = v; gutIn.querySelector('input').disabled = v; if (v) { s.gutter = s.margin; gutIn.querySelector('input').value = s.margin; } })),
    h('span.lbl', 'Panel border'), h('div.row', numField('', s.borderW, (v) => { s.borderW = v; }, { min: 0, max: 80, unit: 'px' }), colorField('Colour', s.borderColor, (v) => { s.borderColor = v; })),
    h('span.lbl', 'Colours'), h('div.row', colorField('Page', s.pageColor, (v) => { s.pageColor = v; }), colorField('Empty panel', s.panelColor, (v) => { s.panelColor = v; })),
    h('span.lbl', 'Guides'), h('div.row', numField('Columns', s.guides?.cols || 0, (v) => { s.guides = { ...(s.guides || {}), cols: v, show: true }; }, { min: 0, max: 12 }), numField('Rows', s.guides?.rows || 0, (v) => { s.guides = { ...(s.guides || {}), rows: v, show: true }; }, { min: 0, max: 12 })),
    h('span.lbl', 'Reading order'), seg([[false, 'Left → right'], [true, 'Right → left (manga)']].map(([v, l]) => [String(v), l]), String(s.rtl), (v) => { s.rtl = v === 'true'; }),
  );
  let asDefault = false;
  const ok = await modal('Comic settings', [body, h('p.small.muted', 'Margin and gutter apply to new layouts, splits and snapping; guides are even rows and columns inside the margin that panels snap to. Changing the page size scales every page to fit.'),
    switchEl('Also use page size, margin, gutter, border and guides as the defaults for new comics', false, (v) => { asDefault = v; })],
  [{ label: 'Cancel', value: false }, { label: 'Save', primary: true, value: true }], { wide: true });
  if (!ok) return false;
  if (s.linked) s.gutter = s.margin;
  const sx = s.pageW / p.settings.pageW, sy = s.pageH / p.settings.pageH;
  if (sx !== 1 || sy !== 1) {
    const k = Math.min(sx, sy);
    for (const pg of p.pages) {
      for (const pn of pg.panels) { pn.pts = pn.pts.map((q) => ({ x: q.x * sx, y: q.y * sy })); for (const im of pn.imgs) { im.x *= sx; im.y *= sy; im.s *= k; } }
      for (const g of pg.groups) for (const b of g.bubbles) { b.x *= sx; b.y *= sy; b.size = Math.round(b.size * k); if (b.w) { b.w *= k; b.h = (b.h || 0) * k || null; } if (b.tail.x != null) { b.tail.x *= k; b.tail.y *= k; } }
    }
  }
  p.settings = normalize({ settings: s }).settings;
  if (asDefault) setSettings({ newComic: { size: PAGE_SIZES.find((x) => x[2] === s.pageW && x[3] === s.pageH)?.[0] || state.settings.newComic.size, margin: s.margin, gutter: s.gutter, linked: s.linked, borderW: s.borderW, cols: s.guides?.cols || 0, rows: s.guides?.rows || 0 } });
  app.save();
  return true;
}

// ------------------------------------------------------------------ app settings

function newComicDefaults() {
  const D = { ...state.settings.newComic };
  const save = () => setSettings({ newComic: { ...D } });
  const gut = numField('Gutter', D.linked ? D.margin : D.gutter, (v) => { D.gutter = v; save(); }, { min: 0, max: 1000, unit: 'px' });
  gut.querySelector('input').disabled = D.linked;
  return h('div.col', { style: { gap: '6px' } },
    h('div.row.wrap', h('span.small.muted', 'Page size'), select(PAGE_SIZES.map(([id, l]) => [id, l]), D.size, (v) => { D.size = v; save(); })),
    h('div.row.wrap',
      numField('Margin', D.margin, (v) => { D.margin = v; if (D.linked) { D.gutter = v; gut.querySelector('input').value = v; } save(); }, { min: 0, max: 1000, unit: 'px' }),
      gut, switchEl('Gutter = margin', D.linked, (v) => { D.linked = v; gut.querySelector('input').disabled = v; if (v) { D.gutter = D.margin; gut.querySelector('input').value = D.margin; } save(); })),
    h('div.row.wrap', numField('Border', D.borderW, (v) => { D.borderW = v; save(); }, { min: 0, max: 80, unit: 'px' }),
      numField('Guide columns', D.cols || 0, (v) => { D.cols = v; save(); }, { min: 0, max: 12 }), numField('rows', D.rows || 0, (v) => { D.rows = v; save(); }, { min: 0, max: 12 })));
}

export async function appSettings() {
  const grid = h('div.theme-grid');
  const draw = () => {
    grid.replaceChildren(...THEMES.map((t) => {
      const cv = h('canvas', { style: { position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: '8px' } });
      const sw = h('div.theme-sw' + (activeTheme().id === t.id ? '.on' : ''), { style: { position: 'relative', overflow: 'hidden' }, on: { click: () => { pickTheme(t); draw(); } } }, cv, h('span', { style: { position: 'relative' } }, t.name));
      requestAnimationFrame(() => drawBackdrop(cv, t, true));
      if (!t.gradient.length) sw.style.background = '#000';
      return sw;
    }));
  };
  draw();
  await modal('Settings', [
    h('div.label', 'Theme'), grid,
    switchEl('Follow the system’s light / dark setting', state.settings.followSystem, (v) => { setSettings({ followSystem: v }); pickTheme(activeTheme()); draw(); }),
    h('div.label', 'New comics'), newComicDefaults(),
    h('div.label', 'Input'),
    switchEl('Block middle-click paste (Linux pastes the last highlighted text into text boxes on a middle click)', state.settings.blockMiddlePaste, (v) => setSettings({ blockMiddlePaste: v })),
    h('div.label', 'Planner'),
    switchEl('Snap panel edges to clean angles and guides (hold Alt to override)', state.settings.snap, (v) => setSettings({ snap: v })),
    h('div.label', 'Keyboard'),
    h('div.keys',
      h('kbd', 'Tab'), 'Switch between Plan and Assemble',
      h('kbd', 'V'), 'Select / move', h('kbd', 'P'), 'Draw a new panel', h('kbd', 'K'), 'Split a panel with a cut', h('kbd', 'T'), 'Speech bubble', h('kbd', 'C'), 'Chain a bubble to the selected one',
      h('kbd', 'Ctrl Z / Ctrl Shift Z'), 'Undo / redo', h('kbd', 'Del'), 'Delete the selection', h('kbd', 'Ctrl D'), 'Duplicate the selection',
      h('kbd', 'Arrows'), 'Nudge (Shift: 10×)', h('kbd', '[ ]'), 'Rotate an image (Shift: 15°)', h('kbd', 'F'), 'Flip an image', h('kbd', 'Space + drag / middle drag'), 'Pan',
      h('kbd', 'Wheel'), 'Zoom at the pointer', h('kbd', 'Shift / Alt + wheel'), 'Pan sideways / up and down', h('kbd', '0'), 'Fit the page', h('kbd', 'PgUp / PgDn'), 'Previous / next page', h('kbd', 'Alt'), 'Turn snapping off while dragging'),
  ], [{ label: 'Close', primary: true, value: true }], { wide: true });
}
