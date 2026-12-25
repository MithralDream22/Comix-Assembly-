// Writer mode: the whole comic as one script. Pages and panels follow the cursor in a live preview;
// everything written here is the same text the planner shows (panel shot, description, dialogue).

import { app } from './app.js';
import { h, select as selectEl, lsGet, lsSet, debounce, makeCanvas, modal } from './util.js';
import { presetGrid } from './home.js';
import { applyLayoutToPage } from './layouts.js';
import { SHOTS, newPage, newPanel, onImageLoaded } from './store.js';
import { renderPage, gutterAcross } from './render.js';
import { bounds, rectPts, splitWithGutter, tracePath } from './geom.js';
import { comicMarkdown, copyText, dialogueLines, drawPanelNumbers } from './script.js';

const SPECIAL = { CAPTION: 'Captions', CAP: 'Captions', SFX: 'Sound effects' };
/** "MIRA (thought)" → "MIRA" */
const baseName = (who) => who.replace(/\s*\(.*\)\s*$/, '').trim().toUpperCase();

export function writerView(project, pageId) {
  let cur = { page: project.pages.find((p) => p.id === pageId) || project.pages[0], panel: null };
  const panes = lsGet('comix.writerPanes', { left: innerWidth > 1100, right: innerWidth > 1200 });
  const outline = h('nav.w-outline', { 'aria-label': 'Outline' });
  const doc = h('div.w-doc');
  const previewCv = makeCanvas(10, 10);
  const previewCap = h('div.small.muted', { style: { textAlign: 'center' } });
  const castBox = h('div.col', { style: { gap: '8px' } });
  const right = h('aside.w-right', { 'aria-label': 'Page preview' },
    h('div.label', 'Page preview · follows the cursor'), h('div.w-preview', { title: 'Pick a layout for this page', on: { click: () => pickLayout() } }, previewCv), previewCap,
    h('div.row', { style: { justifyContent: 'center' } }, h('button.btn.small', { title: 'Pick a panel layout for the page in the preview', on: { click: () => pickLayout() } }, '▦ Layout…')),
    h('div.label', { style: { marginTop: '8px' } }, 'Cast'), castBox,
    h('p.small.muted', 'Enter in a line starts the next line; Backspace on an empty name removes it. Names you have used are suggested as you type.'));
  const datalist = h('datalist#w-cast');
  const toggle = (k) => { panes[k] = !panes[k]; lsSet('comix.writerPanes', panes); layout(); };
  const bar = h('div.w-bar',
    h('button.btn.small', { title: 'Outline', on: { click: () => toggle('left') } }, '☰ Outline'),
    h('span.grow'),
    h('button.btn.small', { title: 'Copy the whole script as Markdown', on: { click: () => copyText(comicMarkdown(project)) } }, '⧉ Copy as Markdown'),
    h('button.btn.small', { title: 'Page preview and cast', on: { click: () => toggle('right') } }, 'Preview ▸'));
  const el = h('div.writer', outline, h('div.w-main', bar, h('div.w-scroll', doc)), right, datalist);
  const layout = () => { el.classList.toggle('hide-left', !panes.left); el.classList.toggle('hide-right', !panes.right); el.classList.toggle('compact', innerWidth < 1100); };
  layout();
  addEventListener('resize', layout);

  const save = () => { app.save(); refreshSoon(); };
  const refreshSoon = debounce(() => { buildOutline(); buildCast(); drawPreview(); }, 250);

  // ------------------------------------------------------------------ the document
  const grow = (ta) => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };
  const area = (cls, value, placeholder, onInput, onFocus) => {
    const ta = h('textarea.' + cls, { value, placeholder, rows: 1 });
    ta.addEventListener('input', () => { grow(ta); onInput(ta.value); });
    ta.addEventListener('focus', onFocus);
    requestAnimationFrame(() => grow(ta));
    return ta;
  };
  function focusOn(pg, pn) {
    if (cur.page === pg && cur.panel === pn) return;
    cur = { page: pg, panel: pn };
    app.pageId = pg.id;
    buildOutline(); drawPreview(); app.refreshTop();
  }
  function build() {
    doc.replaceChildren();
    project.pages.forEach((pg, pi) => {
      const sec = h('section.w-page', { id: 'w-' + pg.id });
      sec.append(h('div.w-page-head',
        h('span.w-page-num', `PAGE ${pi + 1}`),
        h('input.w-page-name', { value: pg.name, 'aria-label': 'Page name', on: { input: (e) => { pg.name = e.target.value; save(); }, focus: () => focusOn(pg, null) } }),
        h('span.small.muted', `${pg.panels.length} panel${pg.panels.length === 1 ? '' : 's'}`)),
      area('w-notes', pg.notes || '', 'What this page has to do…', (v) => { pg.notes = v; save(); }, () => focusOn(pg, null)));
      pg.panels.forEach((pn, i) => sec.append(panelBlock(pg, pn, i)));
      sec.append(h('button.w-add', { title: 'Adds a panel by splitting the largest one; reshape it in Plan', on: { click: () => addPanel(pg) } }, '＋ Panel'));
      doc.append(sec);
    });
    doc.append(h('button.w-add.page', { on: { click: () => { const pg = newPage(project); project.pages.push(pg); app.save(); build(); buildOutline(); document.getElementById('w-' + pg.id)?.scrollIntoView({ behavior: 'smooth' }); } } }, '＋ Page'));
  }
  function panelBlock(pg, pn, i) {
    const shot = selectEl([['', 'Shot…'], ...SHOTS.map(([c, l]) => [c, l])], pn.shot || '', (v) => { pn.shot = v; save(); }, 'Shot type');
    shot.classList.add('w-shot');
    shot.addEventListener('focus', () => focusOn(pg, pn));
    const lines = h('div.w-lines');
    const rows = dialogueLines(pn).map((l) => ({ who: l.who, text: l.text }));
    const write = () => { pn.dialogue = rows.filter((r) => r.who.trim() || r.text.trim()).map((r) => (r.who.trim() ? `${r.who.trim()}: ${r.text}` : r.text)).join('\n'); save(); };
    const drawRows = (focusIdx = -1, part = 'who') => {
      lines.replaceChildren();
      rows.forEach((r, k) => {
        const who = h('input.w-who', { value: r.who, list: 'w-cast', placeholder: 'NAME', 'aria-label': 'Who speaks', autocapitalize: 'characters' });
        const text = h('textarea.w-text', { value: r.text, rows: 1, placeholder: 'The line…', 'aria-label': 'Line' });
        who.addEventListener('input', () => { r.who = who.value.toUpperCase(); who.value = r.who; write(); });
        who.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); text.focus(); }
          if (e.key === 'Backspace' && !who.value && !text.value) { e.preventDefault(); rows.splice(k, 1); write(); drawRows(Math.max(0, k - 1), 'text'); }
        });
        text.addEventListener('input', () => { grow(text); r.text = text.value; write(); });
        text.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); rows.splice(k + 1, 0, { who: '', text: '' }); drawRows(k + 1, 'who'); }
        });
        for (const f of [who, text]) f.addEventListener('focus', () => focusOn(pg, pn));
        lines.append(h('div.w-line', who, text));
        requestAnimationFrame(() => grow(text));
        if (k === focusIdx) requestAnimationFrame(() => { const f = part === 'who' ? who : text; f.focus(); if (part === 'text') f.setSelectionRange(f.value.length, f.value.length); });
      });
      lines.append(h('button.w-add.line', { on: { click: () => { rows.push({ who: '', text: '' }); drawRows(rows.length - 1, 'who'); } } }, '＋ Line'));
    };
    drawRows();
    return h('div.w-panel', { id: 'w-' + pn.id },
      h('div.w-panel-head', h('span', `PANEL ${i + 1}`), shot),
      area('w-desc', pn.notes || '', 'What we see: setting, who is where, the action, the mood…', (v) => { pn.notes = v; save(); }, () => focusOn(pg, pn)),
      lines);
  }
  function addPanel(pg) {
    const s = project.settings;
    if (!pg.panels.length) { pg.panels.push(newPanel(rectPts(s.margin, s.margin, s.pageW - 2 * s.margin, s.pageH - 2 * s.margin))); }
    else {
      const big = pg.panels.reduce((a, b) => { const A = bounds(a.pts), B = bounds(b.pts); return A.w * A.h >= B.w * B.h ? a : b; });
      const b = bounds(big.pts), tall = b.h >= b.w;
      const c = tall ? { x: 0, y: b.y + b.h / 2 } : { x: b.x + b.w / 2, y: 0 };
      const c2 = tall ? { x: 1, y: c.y } : { x: c.x, y: 1 };
      const parts = splitWithGutter(big.pts, c, c2, gutterAcross(s, c, c2));
      if (parts) { big.pts = parts[0]; pg.panels.splice(pg.panels.indexOf(big) + 1, 0, newPanel(parts[1])); }
      else pg.panels.push(newPanel(rectPts(s.margin, s.margin, 300, 300)));
    }
    app.save(); build(); buildOutline(); drawPreview();
    const pn = pg.panels[pg.panels.length - 1];
    document.querySelector(`#w-${pn.id} .w-desc`)?.focus();
  }

  // ------------------------------------------------------------------ outline, cast, preview
  function buildOutline() {
    outline.replaceChildren(h('div.label', { style: { padding: '0 8px 6px' } }, 'Outline'));
    project.pages.forEach((pg, pi) => {
      outline.append(h('a.w-o' + (cur.page === pg && !cur.panel ? '.cur' : ''), { href: '#', on: { click: (e) => { e.preventDefault(); jump(pg, null); } } },
        h('b.grow', `Page ${pi + 1}${pg.name && pg.name !== 'Page ' + (pi + 1) ? ' · ' + pg.name : ''}`), h('span.w-o-meta', String(pg.panels.length))));
      if (cur.page === pg || panes.expandAll) pg.panels.forEach((pn, i) => outline.append(h('a.w-o.sub' + (cur.panel === pn ? '.cur' : ''), { href: '#', on: { click: (e) => { e.preventDefault(); jump(pg, pn); } } },
        h('span.grow', `${i + 1} · ${(pn.notes || '').split('\n')[0].slice(0, 40) || '…'}`), h('span.w-o-meta', { dataset: { code: pn.shot || '' }, title: SHOTS.find(([c]) => c === pn.shot)?.[1] || '' }, SHOTS.find(([c]) => c === pn.shot)?.[1] || ''))));
    fitShotNames(outline);
    });
  }
  /** Outline rows show the full shot name, or its short code where the name would squeeze the description. */
  function fitShotNames(root) {
    requestAnimationFrame(() => {
      for (const m of root.querySelectorAll('.w-o-meta[data-code]')) {
        if (!m.dataset.code) continue;
        const grow = m.previousElementSibling, row = m.parentElement;
        if (grow.scrollWidth > grow.clientWidth + 1 || row.scrollWidth > row.clientWidth + 1) m.textContent = m.dataset.code;
      }
    });
  }
  function jump(pg, pn) {
    const t = document.getElementById('w-' + (pn || pg).id);
    t?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    t?.querySelector(pn ? '.w-desc' : '.w-notes')?.focus({ preventScroll: true });
    focusOn(pg, pn);
  }
  function buildCast() {
    const count = new Map();
    for (const pg of project.pages) for (const pn of pg.panels) for (const l of dialogueLines(pn)) {
      if (!l.who) continue;
      const k = SPECIAL[baseName(l.who)] || baseName(l.who);
      count.set(k, (count.get(k) || 0) + 1);
    }
    const names = new Set();
    for (const pg of project.pages) for (const pn of pg.panels) for (const l of dialogueLines(pn)) if (l.who) names.add(l.who.toUpperCase());
    datalist.replaceChildren(...[...names].sort().map((n) => h('option', { value: n })));
    const list = [...count.entries()].sort((a, b) => b[1] - a[1]);
    castBox.replaceChildren(...(list.length ? list.map(([n, c]) => h('div.row', h('span.w-ini', n.slice(0, 2)), h('span.grow', { style: { fontWeight: 600 } }, n.charAt(0) + n.slice(1).toLowerCase()), h('span.small.muted', `${c} line${c > 1 ? 's' : ''}`))) : [h('div.small.muted', 'Names appear here as you write dialogue.')]));
  }
  async function pickLayout() {
    const pg = cur.page;
    if (!pg) return;
    let polys = null;
    const body = [h('p.small.muted', 'Pick a layout for this page. What you wrote carries over by panel number. Fine-tune the panels in Assemble with ✎ Edit panels.'),
      presetGrid(project, (pl) => { polys = pl; document.querySelector('.modal-back .btn.primary')?.click(); })];
    const ok = await modal(`Layout · page ${project.pages.indexOf(pg) + 1}`, body, [{ label: 'Cancel', value: false }, { label: 'Close', primary: true, value: true }], { wide: true });
    if (!ok || !polys) return;
    if (!(await applyLayoutToPage(pg, polys))) return;
    cur.panel = null;
    app.save(); build(); buildOutline(); drawPreview();
  }
  function drawPreview() {
    const pg = cur.page, s = project.settings;
    if (!pg) return;
    const W = 260, k = W / s.pageW;
    previewCv.width = Math.round(W * 2); previewCv.height = Math.round(s.pageH * k * 2);
    previewCv.style.width = W + 'px'; previewCv.style.height = s.pageH * k + 'px';
    const ctx = previewCv.getContext('2d');
    ctx.setTransform(2 * k, 0, 0, 2 * k, 0, 0);
    renderPage(ctx, project, pg);
    drawPanelNumbers(ctx, pg, s.pageW, true, 0.05);
    if (cur.panel) { ctx.save(); ctx.strokeStyle = '#ff3d9a'; ctx.lineWidth = 3 / k; tracePath(ctx, cur.panel.pts); ctx.stroke(); ctx.restore(); }
    const pi = project.pages.indexOf(pg), ni = cur.panel ? pg.panels.indexOf(cur.panel) : -1;
    const shot = cur.panel && SHOTS.find(([c]) => c === cur.panel.shot);
    previewCap.textContent = `Page ${pi + 1}` + (ni >= 0 ? ` · writing panel ${ni + 1}${shot ? ' · ' + shot[1] : ''}` : '');
  }

  build(); buildOutline(); buildCast(); drawPreview();
  const off = onImageLoaded(drawPreview);
  requestAnimationFrame(() => document.getElementById('w-' + cur.page.id)?.scrollIntoView({ block: 'start' }));
  return {
    el,
    currentPage: () => cur.page,
    destroy() { removeEventListener('resize', layout); off(); },
  };
}
