// The page editor: one canvas, undo, zoom & pan, keyboard. Assemble is the mode you work in; editing the
// panels themselves (shape, size, cuts, layouts) is a separate mode you switch on, so it can't happen by accident.

import { app } from './app.js';
import { h, lsGet, lsSet, clamp, toast } from './util.js';
import { renderPage } from './render.js';
import { tracePath } from './geom.js';
import { onImageLoaded } from './store.js';
import { onFontLoaded } from './bubbles.js';
import { planMode } from './plan.js';
import { assembleMode } from './assemble.js';
import { exportDialog } from './export.js';

export function editorView(project, pageId, mode = 'assemble') {
  const page = project.pages.find((p) => p.id === pageId) || project.pages[0];
  const dpr = () => Math.min(3, devicePixelRatio || 1);

  const canvas = h('canvas');
  const hint = h('div.hint');
  const zoomLbl = h('span');
  const floatEl = h('div.float-bar.hidden');
  const chips = h('div.chips');
  const stage = h('div.stage', canvas, hint, floatEl, chips, h('div.zoom',
    h('button.icon-btn.sm', { title: 'Zoom out', on: { click: () => zoomBy(1 / 1.25) } }, '−'), zoomLbl,
    h('button.icon-btn.sm', { title: 'Zoom in', on: { click: () => zoomBy(1.25) } }, '+'),
    h('button.icon-btn.sm', { title: 'Fit page (0)', on: { click: () => fit() } }, '⤢')));
  const toolcol = h('div.toolcol');
  const sideTabs = h('div.side-tabs');
  const sideBody = h('div.side-body');
  const side = h('div.side', sideTabs, sideBody);
  const resizer = h('div.side-resizer', { title: 'Drag to resize' });
  const left = h('div.left-slot');
  const el = h('div.editor', toolcol, left, stage, resizer, side);
  // side panels: docked on big screens; on small ones (phones, small tablets) they open over the page
  const compact = () => innerWidth < 1100 || innerHeight < 560;
  const panes = lsGet(compact() ? 'comix.panes.compact' : 'comix.panes', compact() ? { left: false, right: false } : { left: true, right: true });
  const applyPanes = () => { el.classList.toggle('hide-left', !panes.left); el.classList.toggle('hide-right', !panes.right); el.classList.toggle('compact', compact()); };
  const togglePane = (k) => {
    panes[k] = !panes[k];
    if (compact() && panes[k]) panes[k === 'left' ? 'right' : 'left'] = false; // one drawer at a time on a small screen
    lsSet(compact() ? 'comix.panes.compact' : 'comix.panes', panes); applyPanes(); buildTools(); setTimeout(size, 0);
  };
  applyPanes();
  const sw = lsGet('comix.sideW', 400);
  side.style.setProperty('--side-w', sw + 'px');

  const E = {
    project, page, canvas, stage, hint, side: sideBody, sideTabs, left, float: floatEl, chips, mode: null, touch: false,
    get compact() { return compact(); }, showPane: (k, on = true) => { if (panes[k] !== on) togglePane(k); }, tool: 'select', sel: null,
    view: { z: 0.3, ox: 0, oy: 0 }, guides: [], keys: { alt: false, shift: false, ctrl: false, space: false },
    get s() { return project.settings; },
    get hr() { return (E.touch ? 16 : 9) / E.view.z; }, // handle radius in page units (bigger for fingers)
    px(n) { return n / E.view.z; },                 // screen px → page units
    toPage(e) { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - E.view.ox) / E.view.z, y: (e.clientY - r.top - E.view.oy) / E.view.z }; },
    toScreen(p) { return { x: p.x * E.view.z + E.view.ox, y: p.y * E.view.z + E.view.oy }; },
    redraw, refreshSide, select, setTool, commit, changed, setHint: (t) => { hint.textContent = t || ''; hint.classList.toggle('hidden', !t); },
    panelAt(p) { for (let i = page.panels.length - 1; i >= 0; i--) { const pn = page.panels[i]; if (inPoly(pn.pts, p)) return pn; } return null; },
    panel(id) { return page.panels.find((x) => x.id === id) || null; },
    group(id) { return page.groups.find((x) => x.id === id) || null; },
  };

  // ------------------------------------------------------------------ undo (snapshots of this page)
  const undo = [], redo = [];
  let lastMark = { key: null, t: 0 };
  /** Call before changing the page. Repeated calls with the same key within a second make one undo step. */
  function commit(key = '') {
    const now = Date.now();
    if (key && key === lastMark.key && now - lastMark.t < 1000) { lastMark.t = now; return; }
    lastMark = { key, t: now };
    undo.push(JSON.stringify(page)); if (undo.length > 150) undo.shift();
    redo.length = 0;
  }
  function restore(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(page));
    const snap = JSON.parse(from.pop());
    for (const k of Object.keys(page)) delete page[k];
    Object.assign(page, snap);
    lastMark = { key: null, t: 0 };
    if (E.sel && !selValid()) E.sel = null;
    changed(); refreshSide();
  }
  const selValid = () => {
    const s = E.sel;
    if (!s) return true;
    if (s.panel && !E.panel(s.panel)) return false;
    if (s.img && !E.panel(s.panel)?.imgs.some((i) => i.id === s.img)) return false;
    if (s.group && !E.group(s.group)) return false;
    if (s.bubble && !E.group(s.group)?.bubbles.some((b) => b.id === s.bubble)) return false;
    return true;
  };
  function changed() { app.save(); redraw(); M()?.changed?.(); if (E.mode === 'plan') modes.assemble.changed(); }

  // ------------------------------------------------------------------ modes & tools
  const modes = { plan: planMode(E), assemble: assembleMode(E) };
  const M = () => modes[E.mode];
  function setMode(m) {
    if (E.mode === m) return;
    const keepSel = E.sel?.panel ? { panel: E.sel.panel } : null;
    M()?.leave?.();
    E.mode = m; app.mode = m; E.sel = keepSel; E.tool = 'select'; E.guides = [];
    el.classList.toggle('panel-edit', m === 'plan');
    M().enter?.();
    // both modes share the left column: pages, layers, images, AI Atelier
    if (!E.left.firstChild) modes.assemble.mountLeft();
    else modes.assemble.refreshLeft();
    buildTools(); refreshSide(); redraw(); app.refreshTop();
  }
  E.editPanels = (on = E.mode !== 'plan') => setMode(on ? 'plan' : 'assemble');
  function setTool(t) { E.tool = t; buildTools(); M().toolChanged?.(); redraw(); }
  function buildTools() {
    const editBtn = h('button.icon-btn.edit-panels' + (E.mode === 'plan' ? '.on' : ''), {
      title: E.mode === 'plan' ? 'Done editing panels (Tab)' : 'Edit panels: shape, size, cut, layouts (Tab)', 'aria-label': 'Edit panels', 'aria-pressed': E.mode === 'plan' ? 'true' : 'false',
      on: { click: () => E.editPanels() } }, svgIcon('panels'));
    toolcol.replaceChildren(editBtn, h('div.sep'), ...M().tools().map((t) => t === '-' ? h('div.sep') :
      h('button.icon-btn' + (t.id && E.tool === t.id ? '.on' : ''), { title: t.title, on: { click: () => (t.action ? t.action() : setTool(t.id)) } }, t.icon)));
    toolcol.append(h('div.grow'),
      h('button.icon-btn' + (panes.left ? '.on' : ''), { title: 'Pages, layers & images panel', 'aria-label': 'Left panel', on: { click: () => togglePane('left') } }, svgIcon('left')),
      h('button.icon-btn' + (panes.right ? '.on' : ''), { title: (E.mode === 'plan' ? 'Page & layouts' : 'Lettering & properties') + ' panel', 'aria-label': 'Right panel', on: { click: () => togglePane('right') } }, svgIcon('right')),
      h('div.sep'),
      h('button.icon-btn', { title: 'Undo (Ctrl Z)', on: { click: () => restore(undo, redo) } }, '↶'), h('button.icon-btn', { title: 'Redo (Ctrl Shift Z)', on: { click: () => restore(redo, undo) } }, '↷'));
  }
  function select(sel) { E.sel = sel; refreshSide(); redraw(); }
  let sideT = 0;
  function refreshSide() {
    cancelAnimationFrame(sideT);
    sideT = requestAnimationFrame(() => {
      const keep = sideBody.scrollTop, focus = document.activeElement?.dataset?.key;
      sideBody.replaceChildren(); sideTabs.replaceChildren();
      M().side(sideBody, sideTabs);
      floatEl.replaceChildren(); const fl = M().float?.(floatEl); floatEl.classList.toggle('hidden', !fl);
      chips.replaceChildren(...(M().chips?.() || []));
      positionFloat();
      sideBody.scrollTop = keep;
      if (focus) { const f = sideBody.querySelector(`[data-key="${CSS.escape(focus)}"]`); if (f) { f.focus(); try { f.setSelectionRange(f.value.length, f.value.length); } catch { /* not text */ } } }
    });
  }

  // ------------------------------------------------------------------ view
  function size() {
    const r = stage.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(r.width * dpr())); canvas.height = Math.max(1, Math.round(r.height * dpr()));
    redraw();
  }
  function fit() {
    const r = stage.getBoundingClientRect(), s = E.s, pad = 36;
    const z = Math.min((r.width - pad * 2) / s.pageW, (r.height - pad * 2) / s.pageH);
    E.view.z = clamp(z, 0.02, 8);
    E.view.ox = (r.width - s.pageW * E.view.z) / 2; E.view.oy = (r.height - s.pageH * E.view.z) / 2;
    redraw();
  }
  function zoomAt(f, sx, sy) {
    const z = clamp(E.view.z * f, 0.03, 8), k = z / E.view.z;
    E.view.ox = sx - (sx - E.view.ox) * k; E.view.oy = sy - (sy - E.view.oy) * k; E.view.z = z;
    redraw(); M().viewChanged?.();
  }
  /** Keep the floating bar next to what it belongs to (above it, or below when there is no room). */
  function positionFloat() {
    if (floatEl.classList.contains('hidden')) return;
    const r = M().floatAnchor?.();
    if (!r) { floatEl.style.visibility = 'hidden'; return; }
    const a = E.toScreen({ x: r.x, y: r.y }), b = E.toScreen({ x: r.x + r.w, y: r.y + r.h });
    const sr = stage.getBoundingClientRect(), fw = floatEl.offsetWidth, fh = floatEl.offsetHeight;
    let x = (a.x + b.x) / 2 - fw / 2, y = a.y - fh - 12;
    if (y < 8) y = b.y + 12;
    // keep clear of the chips and zoom along the bottom: else sit just inside the top of the selection
    if (y + fh > sr.height - 52) y = clamp(a.y + 8, 8, Math.max(8, sr.height - fh - 52));
    floatEl.style.left = clamp(x, 8, Math.max(8, sr.width - fw - 8)) + 'px';
    floatEl.style.top = y + 'px';
    floatEl.style.visibility = 'visible';
  }
  function zoomBy(f) { const r = stage.getBoundingClientRect(); zoomAt(f, r.width / 2, r.height / 2); }

  let raf = 0;
  function redraw() { if (!raf) raf = requestAnimationFrame(draw); }
  function draw() {
    raf = 0;
    const ctx = canvas.getContext('2d'), d = dpr(), s = E.s, v = E.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(d * v.z, 0, 0, d * v.z, d * v.ox, d * v.oy);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 24 / v.z; ctx.shadowOffsetY = 6 / v.z;
    ctx.fillStyle = s.pageColor; ctx.fillRect(0, 0, s.pageW, s.pageH); ctx.restore();
    ctx.imageSmoothingQuality = v.z < 0.6 ? 'medium' : 'high';
    renderPage(ctx, project, page, { editText: E.editing });
    M().overlay(ctx);
    positionFloat();
    // snap guides
    if (E.guides.length) {
      ctx.save(); ctx.strokeStyle = '#ff3d9a'; ctx.lineWidth = 1 / v.z; ctx.setLineDash([6 / v.z, 4 / v.z]);
      for (const g of E.guides) { ctx.beginPath(); if (g.x != null) { ctx.moveTo(g.x, -1e5); ctx.lineTo(g.x, 1e5); } else if (g.y != null) { ctx.moveTo(-1e5, g.y); ctx.lineTo(1e5, g.y); } else if (g.a) { ctx.moveTo(g.a.x, g.a.y); ctx.lineTo(g.b.x, g.b.y); } ctx.stroke(); }
      ctx.restore();
    }
    zoomLbl.textContent = Math.round(v.z * 100) + '%';
  }

  // ------------------------------------------------------------------ pointer
  let pan = null, active = false, lastClick = { t: 0, x: 0, y: 0 };
  // two fingers: pinch to zoom, move to pan
  const touches = new Map();
  let pinch = null;
  const pinchState = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; };
  canvas.addEventListener('pointerdown', (e) => {
    E.touch = e.pointerType === 'touch';
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        if (active) { active = false; M().cancel?.(); E.guides = []; }
        const r = canvas.getBoundingClientRect(), st = pinchState();
        pinch = { ...st, z: E.view.z, ox: E.view.ox, oy: E.view.oy, rl: r.left, rt: r.top };
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (touches.size > 2) return;
    }
    if (e.button === 1 || (e.button === 0 && E.keys.space)) { pan = { x: e.clientX, y: e.clientY, ox: E.view.ox, oy: E.view.oy }; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; e.preventDefault(); return; }
    if (e.button !== 0) return;
    document.activeElement?.blur?.();
    e.preventDefault(); // keeps focus where the editor puts it (e.g. a new bubble's text box)
    canvas.setPointerCapture(e.pointerId);
    const p = E.toPage(e);
    const now = performance.now();
    const dbl = now - lastClick.t < 380 && Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) < 8;
    lastClick = { t: dbl ? 0 : now, x: e.clientX, y: e.clientY };
    syncKeys(e);
    if (dbl && M().dbl?.(p, e)) { active = false; return; }
    active = true;
    M().down(p, e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size >= 2) {
      const st = pinchState(), z = clamp(pinch.z * (st.d / pinch.d), 0.03, 8);
      const px = (pinch.mx - pinch.rl - pinch.ox) / pinch.z, py = (pinch.my - pinch.rt - pinch.oy) / pinch.z;
      E.view.z = z; E.view.ox = st.mx - pinch.rl - px * z; E.view.oy = st.my - pinch.rt - py * z;
      redraw(); M().viewChanged?.(); return;
    }
    if (pan) { E.view.ox = pan.ox + e.clientX - pan.x; E.view.oy = pan.oy + e.clientY - pan.y; redraw(); M().viewChanged?.(); return; }
    syncKeys(e);
    const p = E.toPage(e);
    if (active) M().move(p, e); else M().hover?.(p, e);
  });
  const end = (e) => {
    touches.delete(e.pointerId);
    if (pinch) { if (touches.size < 2) pinch = null; return; }
    if (pan) { pan = null; canvas.style.cursor = ''; return; }
    if (!active) return;
    active = false; syncKeys(e);
    M().up(E.toPage(e), e);
    E.guides = []; redraw();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointerleave', () => { if (!active && !pan) M().hover?.(null); });
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const k = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
    // the wheel zooms at the pointer; Shift + wheel pans sideways, Alt + wheel pans up and down
    if (e.shiftKey || e.altKey) {
      const d = (e.deltaY || e.deltaX) * k;
      if (e.shiftKey) E.view.ox -= d; else E.view.oy -= d;
      redraw(); M().viewChanged?.();
    } else zoomAt(Math.exp(-clamp(e.deltaY * k, -300, 300) * 0.0022), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  function syncKeys(e) { E.keys.alt = e.altKey; E.keys.shift = e.shiftKey; E.keys.ctrl = e.ctrlKey || e.metaKey; }

  // ------------------------------------------------------------------ keyboard
  const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || e.target?.isContentEditable;
  function onKey(e) {
    if (document.querySelector('.modal-back')) return;
    if (e.type === 'keyup') { if (e.key === ' ') E.keys.space = false; syncKeys(e); return; }
    syncKeys(e);
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'z' && !typing(e)) { e.preventDefault(); e.shiftKey ? restore(redo, undo) : restore(undo, redo); return; }
    if (ctrl && e.key.toLowerCase() === 'y' && !typing(e)) { e.preventDefault(); restore(redo, undo); return; }
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); app.saveNow().then(() => toast('Saved')); return; }
    if (ctrl && e.key.toLowerCase() === 'e') { e.preventDefault(); exportDialog(project, page); return; }
    if (typing(e)) return;
    if (e.key === ' ') { E.keys.space = true; e.preventDefault(); return; }
    if (e.key === 'Tab') { e.preventDefault(); E.editPanels(); return; }
    if (e.key === 'Escape' && E.mode === 'plan' && !E.sel && E.tool === 'select') { E.editPanels(false); return; }
    if (e.key === '0' && !ctrl) { fit(); return; }
    if ((e.key === '+' || e.key === '=') && !ctrl) { zoomBy(1.25); return; }
    if (e.key === '-' && !ctrl) { zoomBy(1 / 1.25); return; }
    if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); app.stepPage(e.key === 'PageDown' ? 1 : -1); return; }
    if (M().key?.(e)) { e.preventDefault(); return; }
    if (e.key === 'Escape') { select(null); setTool('select'); }
  }
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKey);
  addEventListener('blur', () => { E.keys.space = false; });

  // ------------------------------------------------------------------ side panel resize
  resizer.addEventListener('pointerdown', (e) => {
    resizer.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = side.getBoundingClientRect().width;
    const mv = (ev) => { const w = clamp(w0 - (ev.clientX - x0), 280, 700); side.style.setProperty('--side-w', w + 'px'); };
    const up = () => { resizer.removeEventListener('pointermove', mv); lsSet('comix.sideW', side.getBoundingClientRect().width); size(); };
    resizer.addEventListener('pointermove', mv); resizer.addEventListener('pointerup', up, { once: true });
  });

  addEventListener('resize', applyPanes);
  const ro = new ResizeObserver(() => { const first = !canvas.width || canvas.width === 300; size(); if (first || !E._fitted) { fit(); E._fitted = true; } });
  ro.observe(stage);
  const offs = [onImageLoaded(redraw), onFontLoaded(redraw)];

  E.setMode = setMode;
  window.__comix = { E }; // handy from the dev tools console
  E.fit = fit;
  setMode('assemble');
  if (mode === 'plan') setMode('plan'); // moving between pages keeps panel editing on
  return {
    el, E,
    destroy() { ro.disconnect(); removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); offs.forEach((f) => f?.()); M()?.leave?.(); },
  };
}

function svgIcon(kind) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '18'); svg.setAttribute('height', '18'); svg.setAttribute('viewBox', '0 0 18 18'); svg.setAttribute('aria-hidden', 'true');
  if (kind === 'panels') {
    svg.innerHTML = '<rect x="2" y="2" width="14" height="14" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2 8h7M9 2v14" stroke="currentColor" stroke-width="1.5"/><rect x="7.6" y="6.6" width="2.8" height="2.8" fill="currentColor"/>';
    return svg;
  }
  svg.innerHTML = kind === 'left'
    ? '<rect x="2" y="3" width="14" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="2" y="3" width="5" height="12" rx="1" fill="currentColor" opacity=".55"/>'
    : '<rect x="2" y="3" width="14" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="11" y="3" width="5" height="12" rx="1" fill="currentColor" opacity=".55"/>';
  return svg;
}

function inPoly(pts, p) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export { tracePath };
