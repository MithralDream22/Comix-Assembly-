// Plan mode: shape the panels (vector-style editing with soft snapping) and write what goes in each one.

import { h, seg, select as selectEl, toast, prompt, confirm, clone, uid, modal, clamp, lsGet, lsSet, debounce } from './util.js';
import { renderThumb } from './render.js';
import { addPageAt } from './home.js';
import { pageMarkdown, copyText, drawShotPill } from './script.js';
import { saveText, saveSheet } from './export.js';
import { app } from './app.js';
import { state, setSettings } from './state.js';
import { bounds, centroid, segDist, tracePath, rectPts, splitWithGutter, isRect, dist, contains, area } from './geom.js';
import { gutterOf, gridGuides } from './render.js';
const STATUS_DOT = { plan: '#8FD0FF', art: '#FFD479', letter: '#FFB0D8', done: '#7FE3A2' };
import { newPanel, STATUSES, SHOTS } from './store.js';
import { saveUserLayout, deleteUserLayout } from './layouts.js';
import { presetGrid } from './home.js';

const DEG = Math.PI / 180;

export function planMode(E) {
  const page = E.page;
  let drag = null, hover = null;

  const snapOn = () => state.settings.snap && !E.keys.alt;
  const thr = () => 9 / E.view.z;

  // ------------------------------------------------------------------ guides for snapping
  function guideLines(exclude) {
    const s = E.s, m = s.margin, g = gutterOf(s);
    const xs = [m, s.pageW - m, s.pageW / 2], ys = [m, s.pageH - m, s.pageH / 2];
    const gg = gridGuides(s);
    for (const [a, b] of gg.cols) xs.push(a, b);
    for (const [a, b] of gg.rows) ys.push(a, b);
    for (const pn of page.panels) {
      if (pn === exclude) continue;
      const b = bounds(pn.pts);
      xs.push(b.x, b.x1, b.x - g, b.x1 + g); ys.push(b.y, b.y1, b.y - g, b.y1 + g);
      // corners, and the gutter's distance from them (so corners can be lined up by hand)
      for (const p of pn.pts) { xs.push(p.x, p.x - g, p.x + g); ys.push(p.y, p.y - g, p.y + g); }
    }
    return { xs, ys };
  }
  /** Every other panel's edges, pushed out by the gutter: where the facing edge of a neighbour belongs. */
  function gutterLines(exclude) {
    const g = gutterOf(E.s), out = [];
    for (const pn of page.panels) {
      if (pn === exclude) continue;
      const n = pn.pts.length, sgn = area(pn.pts) > 0 ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const a = pn.pts[i], b = pn.pts[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
        if (L < 20) continue;
        const nx = (dy / L) * sgn, ny = (-dx / L) * sgn; // outward normal
        out.push({ p: { x: a.x + nx * g, y: a.y + ny * g }, d: { x: dx / L, y: dy / L }, L, slanted: Math.abs(dx) > 0.5 && Math.abs(dy) > 0.5 });
      }
    }
    return out;
  }
  /** The nearest gutter line to p (within the snap distance, alongside its edge), and p projected onto it. */
  function nearestGutterLine(p, lines, slantedOnly = true) {
    let best = null, bd = thr() * 1.3;
    for (const ln of lines) {
      if (slantedOnly && !ln.slanted) continue;
      const t = (p.x - ln.p.x) * ln.d.x + (p.y - ln.p.y) * ln.d.y;
      if (t < -ln.L * 0.3 || t > ln.L * 1.3) continue;
      const q = { x: ln.p.x + ln.d.x * t, y: ln.p.y + ln.d.y * t }, d = dist(p, q);
      if (d < bd) { bd = d; best = { ln, q }; }
    }
    return best;
  }
  /** Where the line (p, d) crosses the line (q, e); null if parallel. */
  function cross(p, d, q, e) {
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den;
    return { x: p.x + d.x * t, y: p.y + d.y * t };
  }
  const nearest = (v, list) => { let best = null, bd = thr(); for (const c of list) { const d = Math.abs(c - v); if (d < bd) { bd = d; best = c; } } return best; };

  /** Soft snap for a corner: edges to its neighbours prefer 90° (and lightly 45°); then guides. */
  function snapVertex(pn, i, p) {
    if (!snapOn()) return p;
    const n = pn.pts.length, prev = pn.pts[(i - 1 + n) % n], next = pn.pts[(i + 1) % n];
    const cons = [];
    for (const q of [prev, next]) {
      const ang = Math.atan2(p.y - q.y, p.x - q.x), len = dist(p, q);
      if (len < 10) continue;
      const k = Math.round(ang / (45 * DEG)), dev = Math.abs(ang - k * 45 * DEG), axis = k % 2 === 0;
      if (dev < (axis ? 6 : 2.5) * DEG) cons.push({ q, dir: { x: Math.round(Math.cos(k * 45 * DEG) * 1e6) / 1e6, y: Math.round(Math.sin(k * 45 * DEG) * 1e6) / 1e6 }, axis });
    }
    const { xs, ys } = guideLines(pn);
    // neighbours are not guides for themselves, but other corners of this panel are
    pn.pts.forEach((q, j) => { if (j !== i) { xs.push(q.x); ys.push(q.y); } });
    let out = { ...p };
    E.guides = [];
    // a slanted neighbour: put this corner on the line one gutter away from its facing edge, and keep
    // the corner on a straight neighbouring edge or a guide line if one is close
    const gl = nearestGutterLine(p, gutterLines(pn));
    if (gl) {
      const { ln } = gl;
      let q = gl.q;
      const axisCon = cons.find((c) => c.axis);
      const sx = nearest(q.x, xs), sy = nearest(q.y, ys);
      const along = Math.abs(ln.d.x) > Math.abs(ln.d.y); // the gutter line runs mostly sideways
      if (axisCon) q = cross(ln.p, ln.d, axisCon.q, axisCon.dir) || q;
      else if (!along && sy != null) { q = cross(ln.p, ln.d, { x: 0, y: sy }, { x: 1, y: 0 }) || q; E.guides.push({ y: sy }); }
      else if (along && sx != null) { q = cross(ln.p, ln.d, { x: sx, y: 0 }, { x: 0, y: 1 }) || q; E.guides.push({ x: sx }); }
      if (dist(q, p) < thr() * 4) {
        E.guides.push({ a: { x: ln.p.x - ln.d.x * ln.L * 0.1, y: ln.p.y - ln.d.y * ln.L * 0.1 }, b: { x: ln.p.x + ln.d.x * ln.L * 1.1, y: ln.p.y + ln.d.y * ln.L * 1.1 } });
        if (axisCon) E.guides.push({ a: axisCon.q, b: q });
        return q;
      }
      E.guides = [];
    }
    if (cons.length >= 2) {
      const [c1, c2] = cons, den = c1.dir.x * c2.dir.y - c1.dir.y * c2.dir.x;
      if (Math.abs(den) > 1e-6) {
        const t = ((c2.q.x - c1.q.x) * c2.dir.y - (c2.q.y - c1.q.y) * c2.dir.x) / den;
        out = { x: c1.q.x + c1.dir.x * t, y: c1.q.y + c1.dir.y * t };
        E.guides.push({ a: c1.q, b: out }, { a: c2.q, b: out });
        return out;
      }
    }
    const c = cons[0];
    if (c && c.axis && Math.abs(c.dir.y) < 1e-6) { out.y = c.q.y; const sx = nearest(p.x, xs); if (sx != null) { out.x = sx; E.guides.push({ x: sx }); } E.guides.push({ a: c.q, b: out }); return out; }
    if (c && c.axis) { out.x = c.q.x; const sy = nearest(p.y, ys); if (sy != null) { out.y = sy; E.guides.push({ y: sy }); } E.guides.push({ a: c.q, b: out }); return out; }
    if (c) { const t = (p.x - c.q.x) * c.dir.x + (p.y - c.q.y) * c.dir.y; out = { x: c.q.x + c.dir.x * t, y: c.q.y + c.dir.y * t }; E.guides.push({ a: c.q, b: out }); return out; }
    const sx = nearest(p.x, xs), sy = nearest(p.y, ys);
    if (sx != null) { out.x = sx; E.guides.push({ x: sx }); }
    if (sy != null) { out.y = sy; E.guides.push({ y: sy }); }
    return out;
  }
  /** Put edge i→j of pn on the nearest nearly parallel gutter line; its ends slide along their other edges. */
  function snapSlantedEdge(pn, i, j, start) {
    const n = pn.pts.length, a = pn.pts[i], b = pn.pts[j], L = dist(a, b);
    if (L < 20) return;
    const dir = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let best = null, bd = thr() * 1.5;
    for (const ln of gutterLines(pn)) {
      if (Math.abs(dir.x * ln.d.y - dir.y * ln.d.x) > Math.sin(8 * DEG)) continue; // not parallel enough
      const t = (mid.x - ln.p.x) * ln.d.x + (mid.y - ln.p.y) * ln.d.y;
      if (t < -ln.L * 0.2 || t > ln.L * 1.2) continue;
      const d = Math.abs((mid.x - ln.p.x) * ln.d.y - (mid.y - ln.p.y) * ln.d.x);
      if (d < bd) { bd = d; best = ln; }
    }
    if (!best) return;
    const pi = start[(i - 1 + n) % n], pj = start[(j + 1) % n];
    const ea = { x: start[i].x - pi.x, y: start[i].y - pi.y }, eb = { x: start[j].x - pj.x, y: start[j].y - pj.y }; // the neighbouring edges keep their angle
    const qa = Math.hypot(ea.x, ea.y) > 1 ? cross(pi, ea, best.p, best.d) : null;
    const qb = Math.hypot(eb.x, eb.y) > 1 ? cross(pj, eb, best.p, best.d) : null;
    if (!qa || !qb || dist(qa, a) > L || dist(qb, b) > L) return;
    pn.pts[i] = qa; pn.pts[j] = qb;
    E.guides.push({ a: { x: best.p.x - best.d.x * best.L * 0.1, y: best.p.y - best.d.y * best.L * 0.1 }, b: { x: best.p.x + best.d.x * best.L * 1.1, y: best.p.y + best.d.y * best.L * 1.1 } });
  }
  function snapPoint(p, exclude = null) {
    if (!snapOn()) return p;
    const { xs, ys } = guideLines(exclude), out = { ...p };
    const sx = nearest(p.x, xs), sy = nearest(p.y, ys);
    E.guides = [];
    if (sx != null) { out.x = sx; E.guides.push({ x: sx }); }
    if (sy != null) { out.y = sy; E.guides.push({ y: sy }); }
    return out;
  }
  /** Snap a moving box: whichever of its edges is nearest a guide. Returns the corrected delta. */
  function snapBox(b, dx, dy, exclude) {
    E.guides = [];
    if (!snapOn()) return { dx, dy };
    const { xs, ys } = guideLines(exclude);
    const pick = (vals, list) => { let best = null; for (const v of vals) { const n = nearest(v, list); if (n != null && (!best || Math.abs(n - v) < Math.abs(best.n - best.v))) best = { n, v }; } return best; };
    const bx = pick([b.x + dx, b.x1 + dx], xs), by = pick([b.y + dy, b.y1 + dy], ys);
    if (bx) { dx += bx.n - bx.v; E.guides.push({ x: bx.n }); }
    if (by) { dy += by.n - by.v; E.guides.push({ y: by.n }); }
    return { dx, dy };
  }

  // ------------------------------------------------------------------ hit testing
  function ordered() { const sel = E.panel(E.sel?.panel); return sel ? [sel, ...page.panels.filter((p) => p !== sel).reverse()] : [...page.panels].reverse(); }
  function hitVertex(p) { for (const pn of ordered()) for (let i = 0; i < pn.pts.length; i++) if (dist(pn.pts[i], p) <= E.hr * 1.2) return { pn, i }; return null; }
  function hitEdge(p) {
    const tol = 7 / E.view.z;
    for (const pn of ordered()) for (let i = 0; i < pn.pts.length; i++) { const a = pn.pts[i], b = pn.pts[(i + 1) % pn.pts.length], r = segDist(p, a, b); if (r.d <= tol) return { pn, i, t: r.t }; }
    return null;
  }

  // ------------------------------------------------------------------ editing helpers
  function addPanel(pts, at = page.panels.length) { const pn = newPanel(pts.map((q) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }))); page.panels.splice(at, 0, pn); return pn; }
  function deletePanel(pn) {
    E.commit();
    page.panels = page.panels.filter((x) => x !== pn);
    for (const g of page.groups) if (g.panel === pn.id) g.panel = null;
    E.sel = null; E.changed(); E.refreshSide();
  }
  /** Replace a panel by pieces; the first (in reading order) keeps its notes and images. */
  function replaceWith(pn, polys) {
    const at = page.panels.indexOf(pn);
    const s = E.s, order = (pts) => { const c = centroid(pts); return c.y * 10 + (s.rtl ? -c.x : c.x) * 0.1; };
    polys.sort((a, b) => { const ca = centroid(a), cb = centroid(b); return Math.abs(ca.y - cb.y) > 30 ? ca.y - cb.y : (s.rtl ? cb.x - ca.x : ca.x - cb.x); });
    void order;
    pn.pts = polys[0].map((q) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
    const made = polys.slice(1).map((poly, k) => addPanel(poly, at + 1 + k));
    return [pn, ...made];
  }
  function splitBy(pn, a, b) {
    const parts = splitWithGutter(pn.pts, a, b, gutterOf(E.s));
    if (!parts) return null;
    return replaceWith(pn, parts);
  }
  function splitN(pn, vertical, n) {
    E.commit();
    const b = bounds(pn.pts), g = gutterOf(E.s);
    const len = vertical ? b.w : b.h, piece = (len - (n - 1) * g) / n;
    if (piece < 20) { toast('Not enough room for that many panels'); return; }
    let cur = pn;
    for (let k = 1; k < n; k++) {
      const c = (vertical ? b.x : b.y) + k * piece + (k - 1) * g + g / 2;
      const res = vertical ? splitBy(cur, { x: c, y: 0 }, { x: c, y: 1 }) : splitBy(cur, { x: 0, y: c }, { x: 1, y: c });
      if (!res) break;
      cur = res.find((q) => { const cc = centroid(q.pts); return vertical ? (E.s.rtl ? cc.x < c : cc.x > c) : cc.y > c; }) || res[res.length - 1];
    }
    E.changed(); E.refreshSide();
  }
  function renumber() {
    E.commit();
    const items = page.panels.map((pn) => ({ pn, c: centroid(pn.pts), b: bounds(pn.pts) }));
    const tol = Math.max(30, Math.min(...items.map((i) => i.b.h)) * 0.45);
    items.sort((a, b) => a.c.y - b.c.y);
    const rows = [];
    for (const it of items) { const r = rows[rows.length - 1]; if (r && it.c.y - r.y <= tol) r.items.push(it); else rows.push({ y: it.c.y, items: [it] }); }
    page.panels = rows.flatMap((r) => r.items.sort((a, b) => (E.s.rtl ? b.c.x - a.c.x : a.c.x - b.c.x)).map((i) => i.pn));
    E.changed(); E.refreshSide();
    toast('Panels renumbered in reading order');
  }
  function addPanelSmart() {
    E.commit();
    const s = E.s, m = s.margin, g = gutterOf(s);
    let pts;
    if (!page.panels.length) pts = rectPts(m, m, s.pageW - 2 * m, s.pageH - 2 * m);
    else {
      const bottom = Math.max(...page.panels.map((pn) => bounds(pn.pts).y1));
      if (s.pageH - m - (bottom + g) >= 120) pts = rectPts(m, bottom + g, s.pageW - 2 * m, s.pageH - m - bottom - g);
      else { const w = s.pageW * 0.36, hh = s.pageH * 0.22; pts = rectPts((s.pageW - w) / 2, (s.pageH - hh) / 2, w, hh); }
    }
    const pn = addPanel(pts);
    E.sel = { panel: pn.id }; E.changed(); E.refreshSide();
  }
  function applyLayout(polys) {
    const old = page.panels;
    const lost = old.slice(polys.length).filter((pn) => pn.notes.trim() || (pn.dialogue || '').trim() || pn.imgs.length);
    const go = () => {
      E.commit();
      page.panels = polys.map((pts, i) => {
        const pn = newPanel(clone(pts)), o = old[i];
        if (o) {
          pn.id = o.id; pn.notes = o.notes; pn.shot = o.shot || ''; pn.dialogue = o.dialogue || ''; pn.color = o.color;
          const c0 = centroid(o.pts), c1 = centroid(pts);
          pn.imgs = o.imgs.map((im) => ({ ...im, x: im.x + c1.x - c0.x, y: im.y + c1.y - c0.y }));
        }
        return pn;
      });
      for (const g of page.groups) if (g.panel && !page.panels.some((p) => p.id === g.panel)) g.panel = null;
      E.sel = null; E.changed(); E.refreshSide();
    };
    if (lost.length) confirm('Replace the layout?', `The new layout has fewer panels. ${lost.length} panel${lost.length > 1 ? 's' : ''} with notes or images will be removed (you can undo this).`, 'Replace').then((ok) => ok && go());
    else go();
  }

  // ------------------------------------------------------------------ pointer
  function down(p, e) {
    const tool = E.tool;
    if (tool === 'split') { const a = snapPoint(p); drag = { kind: 'split', a, b: a }; return; }
    if (tool === 'panel') { const a = snapPoint(p); drag = { kind: 'new', a, b: a }; return; }
    const v = hitVertex(p);
    if (v) { E.sel = { panel: v.pn.id, vertex: v.i }; drag = { kind: 'vertex', pn: v.pn, i: v.i, p0: p, start: clone(v.pn.pts), moved: false }; E.refreshSide(); return; }
    const ed = hitEdge(p);
    if (ed) { E.sel = { panel: ed.pn.id, edge: ed.i }; drag = { kind: 'edge', pn: ed.pn, i: ed.i, p0: p, start: clone(ed.pn.pts), moved: false }; E.refreshSide(); return; }
    const pn = E.panelAt(p);
    if (pn) { const was = E.sel?.panel === pn.id; E.sel = { panel: pn.id }; drag = { kind: 'move', pn, p0: p, start: clone(pn.pts), b0: bounds(pn.pts), moved: false }; if (!was) E.refreshSide(); E.redraw(); scrollNote(pn); return; }
    const a = snapPoint(p);
    drag = { kind: 'new', a, b: a, fromEmpty: true };
  }
  function move(p) {
    if (!drag) return;
    const d = drag;
    if (d.kind === 'split') {
      let b = p;
      if (snapOn()) { const ang = Math.atan2(b.y - d.a.y, b.x - d.a.x), k = Math.round(ang / (90 * DEG)); if (Math.abs(ang - k * 90 * DEG) < 7 * DEG) b = k % 2 === 0 ? { x: b.x, y: d.a.y } : { x: d.a.x, y: b.y }; }
      d.b = b; E.redraw(); return;
    }
    if (d.kind === 'new') { let b = snapPoint(p); if (E.keys.shift) { const s = Math.max(Math.abs(b.x - d.a.x), Math.abs(b.y - d.a.y)); b = { x: d.a.x + Math.sign(b.x - d.a.x || 1) * s, y: d.a.y + Math.sign(b.y - d.a.y || 1) * s }; } d.b = b; E.redraw(); return; }
    if (!d.moved && dist(p, d.p0) * E.view.z < 3) return;
    if (!d.moved) { E.commit(); d.moved = true; }
    if (d.kind === 'vertex') {
      const raw = { x: d.start[d.i].x + p.x - d.p0.x, y: d.start[d.i].y + p.y - d.p0.y };
      d.pn.pts[d.i] = snapVertex(d.pn, d.i, raw);
    } else if (d.kind === 'edge') {
      const n = d.pn.pts.length, i = d.i, j = (i + 1) % n, a = d.start[i], b = d.start[j];
      let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      const vertical = Math.abs(a.x - b.x) < 0.5, horizontal = Math.abs(a.y - b.y) < 0.5;
      E.guides = [];
      if (!E.keys.alt && vertical) { dy = 0; if (snapOn()) { const sx = nearest(a.x + dx, guideLines(d.pn).xs); if (sx != null) { dx = sx - a.x; E.guides.push({ x: sx }); } } }
      else if (!E.keys.alt && horizontal) { dx = 0; if (snapOn()) { const sy = nearest(a.y + dy, guideLines(d.pn).ys); if (sy != null) { dy = sy - a.y; E.guides.push({ y: sy }); } } }
      d.pn.pts = d.start.map((q, k) => (k === i || k === j ? { x: q.x + dx, y: q.y + dy } : { ...q }));
      // a slanted edge lies down along a neighbour's facing edge, one gutter away, if it is nearly parallel
      if (snapOn() && !vertical && !horizontal) snapSlantedEdge(d.pn, i, j, d.start);
    } else if (d.kind === 'move') {
      let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      if (E.keys.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      ({ dx, dy } = snapBox(d.b0, dx, dy, d.pn));
      d.pn.pts = d.start.map((q) => ({ x: q.x + dx, y: q.y + dy }));
      // images and bubbles inside travel with the panel
      const ddx = dx - (d.ldx || 0), ddy = dy - (d.ldy || 0);
      for (const im of d.pn.imgs) { im.x += ddx; im.y += ddy; }
      for (const g of page.groups) if (g.place === 'below' && g.panel === d.pn.id) for (const bb of g.bubbles) { bb.x += ddx; bb.y += ddy; }
      d.ldx = dx; d.ldy = dy;
    }
    E.redraw();
  }
  function up() {
    const d = drag; drag = null;
    if (!d) return;
    if (d.kind === 'split') {
      if (dist(d.a, d.b) * E.view.z < 12) { E.redraw(); return; }
      const crossed = page.panels.filter((pn) => crossesPanel(pn.pts, d.a, d.b));
      if (!crossed.length) { toast('Draw the cut across a panel'); E.redraw(); return; }
      E.commit();
      let made = 0;
      for (const pn of crossed) if (splitBy(pn, d.a, d.b)) made++;
      if (!made) toast('That cut leaves no room for a gutter');
      E.changed(); E.refreshSide(); return;
    }
    if (d.kind === 'new') {
      const x = Math.min(d.a.x, d.b.x), y = Math.min(d.a.y, d.b.y), w = Math.abs(d.b.x - d.a.x), hh = Math.abs(d.b.y - d.a.y);
      if (w * E.view.z < 14 || hh * E.view.z < 14) { if (d.fromEmpty) { E.sel = null; E.refreshSide(); } E.redraw(); return; }
      E.commit();
      const pn = addPanel(rectPts(x, y, w, hh));
      E.sel = { panel: pn.id };
      if (E.tool === 'panel') E.setTool('select');
      E.changed(); E.refreshSide(); return;
    }
    if (d.moved) { roundPts(d.pn); E.changed(); }
    E.redraw();
  }
  function dbl(p) {
    if (E.tool !== 'select') return false;
    if (hitVertex(p)) return true; // (a quick second click on a corner must not do anything surprising)
    const ed = hitEdge(p);
    if (ed) {
      E.commit();
      const a = ed.pn.pts[ed.i], b = ed.pn.pts[(ed.i + 1) % ed.pn.pts.length];
      ed.pn.pts.splice(ed.i + 1, 0, { x: a.x + (b.x - a.x) * ed.t, y: a.y + (b.y - a.y) * ed.t });
      E.sel = { panel: ed.pn.id, vertex: ed.i + 1 }; E.changed(); E.setHint('New corner added — drag it to bend the panel. Select a corner and press Delete to remove it.');
      return true;
    }
    const pn = E.panelAt(p);
    if (pn) { const ta = E.side.querySelector(`[data-key="note-${pn.id}"]`); ta?.focus(); return true; }
    return false;
  }
  function hoverAt(p) {
    if (!p) { if (hover) { hover = null; E.redraw(); } return; }
    if (E.tool !== 'select') { E.canvas.style.cursor = 'crosshair'; return; }
    const v = hitVertex(p), ed = v ? null : hitEdge(p), pn = v || ed ? null : E.panelAt(p);
    const next = v ? { v } : ed ? { ed } : pn ? { pn } : null;
    E.canvas.style.cursor = v ? 'grab' : ed ? (isAxisEdge(ed) === 'v' ? 'ew-resize' : isAxisEdge(ed) === 'h' ? 'ns-resize' : 'move') : pn ? 'move' : 'crosshair';
    if (JSON.stringify(sig(next)) !== JSON.stringify(sig(hover))) { hover = next; E.redraw(); }
  }
  const sig = (hv) => hv && { v: hv.v && [hv.v.pn.id, hv.v.i], e: hv.ed && [hv.ed.pn.id, hv.ed.i], p: hv.pn?.id };
  const isAxisEdge = (ed) => { const a = ed.pn.pts[ed.i], b = ed.pn.pts[(ed.i + 1) % ed.pn.pts.length]; return Math.abs(a.x - b.x) < 0.5 ? 'v' : Math.abs(a.y - b.y) < 0.5 ? 'h' : null; };

  function key(e) {
    const pn = E.panel(E.sel?.panel), k = e.key.toLowerCase();
    if (!e.ctrlKey && !e.metaKey) {
      if (k === 'v') { E.setTool('select'); return true; }
      if (k === 'p') { E.setTool('panel'); return true; }
      if (k === 'k') { E.setTool('split'); return true; }
    }
    if (!pn) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (E.sel.vertex != null && pn.pts.length > 3) { E.commit(); pn.pts.splice(E.sel.vertex, 1); E.sel = { panel: pn.id }; E.changed(); return true; }
      deletePanel(pn); return true;
    }
    if ((e.ctrlKey || e.metaKey) && k === 'd') { E.commit(); const c = addPanel(pn.pts.map((q) => ({ x: q.x + 40, y: q.y + 40 })), page.panels.indexOf(pn) + 1); E.sel = { panel: c.id }; E.changed(); E.refreshSide(); return true; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (arrows) {
      E.commit('nudge'); const st = e.shiftKey ? 10 : 1;
      if (E.sel.vertex != null) { const q = pn.pts[E.sel.vertex]; q.x += arrows[0] * st; q.y += arrows[1] * st; }
      else { pn.pts.forEach((q) => { q.x += arrows[0] * st; q.y += arrows[1] * st; }); pn.imgs.forEach((im) => { im.x += arrows[0] * st; im.y += arrows[1] * st; }); }
      E.changed(); return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ drawing
  function overlay(ctx) {
    const z = E.view.z, s = E.s;
    // panels that already hold art are washed out so the plan stays readable
    ctx.save(); ctx.fillStyle = 'rgba(255,255,255,.55)';
    for (const pn of page.panels) if (pn.imgs.length) { tracePath(ctx, pn.pts); ctx.fill(); }
    ctx.restore();
    // margin
    ctx.save(); ctx.strokeStyle = 'rgba(80,140,255,.7)'; ctx.lineWidth = 1 / z; ctx.setLineDash([8 / z, 6 / z]);
    ctx.strokeRect(s.margin, s.margin, s.pageW - 2 * s.margin, s.pageH - 2 * s.margin); ctx.restore();
    drawGrid(ctx, E);
    const selPn = E.panel(E.sel?.panel);
    // hovered edge / panel
    if (hover?.ed && !drag) { const { pn, i } = hover.ed, a = pn.pts[i], b = pn.pts[(i + 1) % pn.pts.length]; ctx.save(); ctx.strokeStyle = '#ff3d9a'; ctx.lineWidth = 4 / z; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.restore(); }
    if (hover?.pn && hover.pn !== selPn && !drag) { ctx.save(); ctx.strokeStyle = 'rgba(255,61,154,.55)'; ctx.lineWidth = 2 / z; tracePath(ctx, hover.pn.pts); ctx.stroke(); ctx.restore(); }
    // numbers
    page.panels.forEach((pn, i) => {
      const b = bounds(pn.pts), c = centroid(pn.pts);
      const r = Math.min(26 / z, b.w / 5, b.h / 5);
      const at = contains(pn.pts, c) ? c : pn.pts[0];
      ctx.save();
      ctx.fillStyle = pn === selPn ? '#ff3d9a' : 'rgba(40,30,90,.85)';
      ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `800 ${r * 1.1}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), at.x, at.y + r * 0.05);
      if (pn.shot) {
        // full name when it fits the panel at a readable size (11 px on screen), else the short code
        const fs = r * 0.62;
        drawShotPill(ctx, pn.shot, at, r, fs, b, 11 / z, 6 / z);
      }
      ctx.restore();
    });
    // a peek at each panel's description, along its bottom edge
    const fs = 12 / z;
    if (z > 0.12) for (const pn of page.panels) {
      const text = (pn.notes || '').trim().split('\n')[0];
      if (!text) continue;
      const b = bounds(pn.pts);
      if (b.w * z < 90 || b.h * z < 70) continue;
      ctx.save(); tracePath(ctx, pn.pts); ctx.clip();
      ctx.font = `500 ${fs}px system-ui, sans-serif`;
      const maxW = b.w - 24 / z, words = text.split(/\s+/), lines = [];
      let line = '';
      for (const w of words) { const t = line ? line + ' ' + w : w; if (line && ctx.measureText(t).width > maxW) { lines.push(line); line = w; if (lines.length === 2) break; } else line = t; }
      if (lines.length < 2 && line) lines.push(line);
      if (lines.length === 2 && words.join(' ').length > lines.join(' ').length) lines[1] = lines[1].replace(/\s*\S*$/, '') + '…';
      const lh = fs * 1.35, y0 = b.y1 - 12 / z - lines.length * lh;
      ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.fillRect(b.x, y0 - 4 / z, b.w, lines.length * lh + 14 / z);
      ctx.fillStyle = '#4A4466'; ctx.textBaseline = 'top';
      lines.forEach((l, k) => ctx.fillText(l, b.x + 12 / z, y0 + k * lh));
      ctx.restore();
    }
    // selected panel
    if (selPn) {
      ctx.save(); ctx.strokeStyle = '#ff3d9a'; ctx.lineWidth = 3 / z; tracePath(ctx, selPn.pts); ctx.stroke();
      if (E.sel.edge != null) { const a = selPn.pts[E.sel.edge], b = selPn.pts[(E.sel.edge + 1) % selPn.pts.length]; ctx.lineWidth = 6 / z; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      ctx.restore();
    }
    // corner handles: selected and hovered panel
    const handles = new Set([selPn, hover?.pn, hover?.v?.pn, hover?.ed?.pn].filter(Boolean));
    for (const pn of handles) pn.pts.forEach((q, i) => {
      const r = E.hr * 0.75, on = pn === selPn && E.sel.vertex === i, hv = hover?.v?.pn === pn && hover.v.i === i;
      ctx.save(); ctx.fillStyle = on || hv ? '#ff3d9a' : '#fff'; ctx.strokeStyle = '#ff3d9a'; ctx.lineWidth = 2 / z;
      ctx.fillRect(q.x - r, q.y - r, r * 2, r * 2); ctx.strokeRect(q.x - r, q.y - r, r * 2, r * 2); ctx.restore();
    });
    // previews
    if (drag?.kind === 'new') {
      const { a, b } = drag; ctx.save(); ctx.fillStyle = 'rgba(255,61,154,.12)'; ctx.strokeStyle = '#ff3d9a'; ctx.lineWidth = 2 / z; ctx.setLineDash([8 / z, 5 / z]);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.restore();
    }
    if (drag?.kind === 'split') {
      const { a, b } = drag, g = gutterOf(s), len = dist(a, b) || 1, nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      ctx.save(); ctx.strokeStyle = '#ff3d9a'; ctx.lineWidth = 2 / z;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.fillStyle = 'rgba(255,61,154,.18)'; ctx.beginPath();
      const ext = 6000, ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      for (const pn of page.panels) if (crossesPanel(pn.pts, a, b)) {
        ctx.save(); tracePath(ctx, pn.pts); ctx.clip();
        ctx.beginPath();
        ctx.moveTo(m.x - ux * ext + nx * g / 2, m.y - uy * ext + ny * g / 2); ctx.lineTo(m.x + ux * ext + nx * g / 2, m.y + uy * ext + ny * g / 2);
        ctx.lineTo(m.x + ux * ext - nx * g / 2, m.y + uy * ext - ny * g / 2); ctx.lineTo(m.x - ux * ext - nx * g / 2, m.y - uy * ext - ny * g / 2); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------ side panel
  function scrollNote(pn) {
    E.side.querySelectorAll('.panel-card').forEach((c) => c.classList.toggle('sel', c.dataset.id === pn?.id));
    E.side.querySelector(`.panel-card[data-id="${pn?.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  /** Text boxes grow with what is written in them. */
  const grow = (ta) => { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight + 2, 40) + 'px'; };
  const autoGrow = (ta) => { requestAnimationFrame(() => grow(ta)); ta.addEventListener('input', () => grow(ta)); return ta; };
  function guideControls() {
    const G = E.s.guides;
    const set = (patch) => { Object.assign(G, patch); app.save(); E.redraw(); };
    const stepper = (key, label) => {
      const val = h('span.small', { style: { minWidth: '16px', textAlign: 'center', fontWeight: 700 } }, String(G[key] || 0));
      const ch = (d) => { set({ [key]: clamp((G[key] || 0) + d, 0, 12), show: true }); val.textContent = String(G[key]); };
      return h('span.row', { style: { gap: '2px' } }, h('span.small.muted', label), h('button.icon-btn.sm', { title: 'Fewer', on: { click: () => ch(-1) } }, '−'), val, h('button.icon-btn.sm', { title: 'More', on: { click: () => ch(1) } }, '+'));
    };
    return h('div.row.wrap', { title: 'Even rows and columns inside the margin, spaced by the gutter. Panels snap to them. (0 = none)' },
      h('span.small.muted', 'Guides:'), stepper('cols', 'Columns'), stepper('rows', 'Rows'),
      h('button.icon-btn.sm' + (G.show ? '.on' : ''), { title: G.show ? 'Hide guides' : 'Show guides', on: { click: () => { set({ show: !G.show }); E.refreshSide(); } } }, '▦'));
  }
  // ------------------------------------------------------------------ the sidebar: Panels · Page · Layouts
  let tab = lsGet('comix.planTab', 'panels');
  const setTab = (t) => { tab = t; lsSet('comix.planTab', t); E.refreshSide(); };
  function tabs(bar) {
    const t = (id, label) => h('button.side-tab' + (tab === id ? '.on' : ''), { role: 'tab', 'aria-selected': tab === id ? 'true' : 'false', on: { click: () => setTab(id) } }, label);
    bar.append(t('panels', `Panels · ${page.panels.length}`), t('page', 'Page'), t('layouts', 'Layouts'), h('span.grow'),
      h('button.side-tab', { title: 'Copy this page’s panel texts as Markdown', on: { click: () => copyText(pageMarkdown(E.project, page)) } }, 'Copy script'));
  }
  function side(el, bar) {
    tabs(bar);
    if (tab === 'page') return pageTab(el);
    if (tab === 'layouts') return layoutsTab(el);
    panelsTab(el);
  }
  function pageTab(el) {
    const s = E.s;
    el.append(h('div.section',
      h('div.label', 'Page'),
      h('div.row', h('input.input.grow', { value: page.name, title: 'Page name', dataset: { key: 'pg-name' }, on: { input: (e) => { page.name = e.target.value; app.save(); app.refreshTop(); } } }),
        (() => { const st = selectEl(STATUSES, page.status, (v) => { page.status = v; app.save(); }, 'Page status'); st.style.width = 'auto'; return st; })()),
      autoGrow(h('textarea.input', { placeholder: 'Page notes: what this page has to do — beats, mood, the page-turn reveal…', value: page.notes, dataset: { key: 'pg-notes' }, on: { input: (e) => { page.notes = e.target.value; app.save(); } } }))),
      h('div.section', h('div.label', 'Panels'),
        h('div.row.wrap',
          h('button.btn.small', { title: 'Add a panel in the free space at the bottom (or drag on an empty area of the page)', on: { click: addPanelSmart } }, '＋ Panel'),
          h('button.btn.small' + (E.tool === 'split' ? '.on' : ''), { title: 'Draw a cut across panels to split them (K)', on: { click: () => E.setTool(E.tool === 'split' ? 'select' : 'split') } }, '✂ Cut'),
          h('button.btn.small', { title: 'Number panels top to bottom, ' + (s.rtl ? 'right to left' : 'left to right'), on: { click: renumber } }, '⇅ Renumber')),
        guideControls(),
        h('div.small.muted', `Margin ${s.margin} px · gutter ${gutterOf(s)} px · ${s.pageW} × ${s.pageH} (⚙ comic settings)`)),
      h('div.section', h('div.label', 'Script out'),
        h('div.row.wrap',
          h('button.btn.small', { title: 'Copy this page’s panel texts as Markdown', on: { click: () => copyText(pageMarkdown(E.project, page)) } }, '⧉ Copy'),
          h('button.btn.small', { title: 'Save this page’s panel texts as a Markdown file', on: { click: () => saveText(`${E.project.name} - page ${E.project.pages.indexOf(page) + 1}.md`, pageMarkdown(E.project, page)) } }, '⤓ .md'),
          h('button.btn.small', { title: 'Save one image: the page preview with numbered panels next to its script', on: { click: () => saveSheet(E.project, page) } }, '🖼 Page + script'))));
  }
  function layoutsTab(el) {
    el.append(h('div.section',
      h('p.small.muted', { style: { margin: 0 } }, 'Pick a layout for this page. Descriptions and art carry over by panel number.'),
      presetGrid(E.project, applyLayout, { onDelete: (ul) => { deleteUserLayout(ul.id); E.refreshSide(); } }),
      h('div.row', h('button.btn.small', { on: { click: async () => { const n = await prompt('Save layout', 'My layout', 'Saved layouts are available in every comic.'); if (n) { saveUserLayout(n, page.panels, E.s); toast('Layout saved'); E.refreshSide(); } } } }, '★ Save this page’s layout'))));
  }
  function panelsTab(el) {
    const selPn = E.panel(E.sel?.panel);
    page.panels.forEach((pn, i) => {
      const focusMe = () => { if (E.sel?.panel !== pn.id) { E.sel = { panel: pn.id }; scrollNote(pn); E.redraw(); rebuildFloat(); } };
      const shot = selectEl([['', 'Shot…'], ...SHOTS.map(([c, l]) => [c, l])], pn.shot || '', (v) => { E.commit('shot'); pn.shot = v; E.changed(); rebuildFloat(); }, 'Shot type');
      shot.classList.add('shot-select'); shot.addEventListener('focus', focusMe);
      const cntText = (k) => (k ? `${k} line${k > 1 ? 's' : ''}` : 'no lines');
      const cnt = h('span.small.muted', { style: { whiteSpace: 'nowrap' } }, cntText(dialogueCount(pn)));
      el.append(h('div.panel-card' + (pn === selPn ? '.sel' : ''), { dataset: { id: pn.id } },
        h('div.panel-card-head',
          h('div.n', { title: 'Select panel', on: { click: () => { E.sel = { panel: pn.id }; E.refreshSide(); E.redraw(); } } }, i + 1),
          shot,
          h('span.grow'),
          cnt,
          h('button.icon-btn.sm', { title: 'Earlier in reading order', 'aria-label': 'Earlier', disabled: i === 0, on: { click: () => { E.commit(); page.panels.splice(i, 1); page.panels.splice(i - 1, 0, pn); E.changed(); E.refreshSide(); } } }, '▲'),
          h('button.icon-btn.sm', { title: 'Later in reading order', 'aria-label': 'Later', disabled: i === page.panels.length - 1, on: { click: () => { E.commit(); page.panels.splice(i, 1); page.panels.splice(i + 1, 0, pn); E.changed(); E.refreshSide(); } } }, '▼')),
        autoGrow(h('textarea.input.desc', {
          placeholder: 'What we see: setting, who is where, the action, the mood…', value: pn.notes, dataset: { key: 'note-' + pn.id },
          on: { input: (e) => { pn.notes = e.target.value; app.save(); E.redraw(); }, focus: focusMe },
        })),
        autoGrow(h('textarea.input.dialogue', {
          placeholder: 'Dialogue, one line each — NAME: line  ·  CAPTION: …  ·  SFX: …', value: pn.dialogue || '', dataset: { key: 'dlg-' + pn.id },
          title: 'In Assemble, each line can become a speech bubble with one click',
          on: { input: (e) => { pn.dialogue = e.target.value; app.save(); cnt.textContent = cntText(dialogueCount(pn)); }, focus: focusMe },
        }))));
    });
    if (!page.panels.length) el.append(h('div.empty', 'No panels yet — open Layouts or drag on the page.'));
    else el.append(h('p.small.muted', { style: { margin: '0 2px' } }, 'Drag on empty space for a new panel; drag a panel, an edge or a corner to shape it. Double-click an edge to add a corner. Alt: no snapping. Two fingers pan and zoom.'));
  }
  const dialogueCount = (pn) => String(pn.dialogue || '').split('\n').filter((l) => l.trim()).length;

  // ------------------------------------------------------------------ the floating bar of the selected panel
  function float(el) {
    const pn = E.panel(E.sel?.panel);
    if (!pn) return false;
    const i = page.panels.indexOf(pn);
    const shot = selectEl([['', 'Shot…'], ...SHOTS.map(([c, l]) => [c, l])], pn.shot || '', (v) => { E.commit('shot'); pn.shot = v; E.changed(); E.refreshSide(); }, 'Shot type');
    shot.classList.add('float-select');
    const ib = (label, title, fn, danger = false) => h('button.fb' + (danger ? '.danger' : ''), { title, 'aria-label': title, on: { click: fn } }, label);
    el.append(...[h('span.fb-title', `Panel ${i + 1}`), shot, h('span.fb-sep'),
      ib(icon('rows'), 'Split into 2 rows', () => splitN(pn, false, 2)), ib(icon('cols'), 'Split into 2 columns', () => splitN(pn, true, 2)),
      ib(icon('dup'), 'Duplicate (Ctrl D)', () => { E.commit(); const c = addPanel(pn.pts.map((q) => ({ x: q.x + 40, y: q.y + 40 })), i + 1); E.sel = { panel: c.id }; E.changed(); E.refreshSide(); }),
      isRect(pn.pts) ? null : ib(icon('rect'), 'Straighten into a rectangle', () => { E.commit(); const b = bounds(pn.pts); pn.pts = rectPts(b.x, b.y, b.w, b.h); E.changed(); E.refreshSide(); }),
      ib(icon('trash'), 'Delete panel (Del)', () => deletePanel(pn), true)].filter(Boolean));
    return true;
  }
  const rebuildFloat = () => { E.float.replaceChildren(); E.float.classList.toggle('hidden', !float(E.float)); E.redraw(); };
  function floatAnchor() { const pn = E.panel(E.sel?.panel); return pn && !drag ? bounds(pn.pts) : null; }

  // ------------------------------------------------------------------ chips along the bottom
  function chips() {
    const s = E.s, G = s.guides;
    return [
      h('button.chip' + (state.settings.snap ? '.on' : ''), { title: 'Snapping (hold Alt to override)', on: { click: () => { setSettings({ snap: !state.settings.snap }); E.refreshSide(); } } }, state.settings.snap ? 'Snap on' : 'Snap off'),
      h('button.chip' + (G.show && (G.cols || G.rows) ? '.on' : ''), { title: 'Row / column guides — set them in the Page tab', on: { click: () => { if (!G.cols && !G.rows) { setTab('page'); E.showPane('right'); return; } G.show = !G.show; app.save(); E.refreshSide(); E.redraw(); } } }, `Guides ${G.cols || 0} × ${G.rows || 0}`),
      h('button.chip', { title: 'Margin and gutter (comic settings)', on: { click: () => app.openSettings?.() } }, `Margin ${s.margin} · Gutter ${gutterOf(s)}`),
    ];
  }

  // ------------------------------------------------------------------ page strip (left)
  const thumbs = new Map();
  function strip() {
    const P = E.project, box = h('div.page-strip', { 'aria-label': 'Pages' }, h('div.label', 'Pages'));
    P.pages.forEach((pg, i) => {
      const cv = thumbs.get(pg.id) || renderThumb(P, pg, 84);
      thumbs.set(pg.id, cv);
      const st = STATUS_DOT[pg.status] || '#8FD0FF';
      box.append(h('button.strip-page' + (pg === page ? '.cur' : ''), { title: `${i + 1}. ${pg.name}`, on: { click: () => { if (pg !== page) app.go('editor', P, pg.id, 'plan'); } } },
        h('span.strip-thumb', cv), h('span.strip-label', h('span.dot', { style: { background: st } }), `${i + 1}`)));
    });
    box.append(h('button.btn.small.block', { title: 'Add a page after this one', on: { click: async () => { if (await addPageAt(P, P.pages.indexOf(page) + 1)) { const pg = P.pages[P.pages.indexOf(page) + 1]; app.go('editor', P, pg.id, 'plan'); } } } }, '＋ Page'));
    return box;
  }
  const refreshThumb = debounce(() => {
    const cv = renderThumb(E.project, page, 84); thumbs.set(page.id, cv);
    const slot = E.left.querySelector('.strip-page.cur .strip-thumb'); if (slot) slot.replaceChildren(cv);
  }, 500);

  return {
    tools: () => [
      { id: 'select', icon: '➚', title: 'Select & edit panels (V)' },
      { id: 'panel', icon: '▭', title: 'Draw a new panel (P) — or just drag on an empty area' },
      { id: 'split', icon: '✂', title: 'Cut panels in two (K): drag a line across them' },
      '-',
      { icon: '＋', title: 'Add a panel in the free space', action: addPanelSmart },
      { icon: state.settings.snap ? '🧲' : '⊘', title: 'Snapping ' + (state.settings.snap ? 'on' : 'off') + ' (hold Alt to override)', action: () => { setSettings({ snap: !state.settings.snap }); E.setTool(E.tool); toast('Snapping ' + (state.settings.snap ? 'on' : 'off')); } },
    ],
    enter() { E.left.replaceChildren(strip()); E.setHint('Plan: drag on empty space for a new panel, edges to resize, corners to reshape. Tab → Assemble.'); setTimeout(() => E.setHint(''), 6000); },
    leave() { E.left.replaceChildren(); },
    changed: refreshThumb,
    cancel() { if (drag?.start && drag.pn) drag.pn.pts = drag.start; drag = null; E.redraw(); },
    float, floatAnchor, chips,
    toolChanged() { E.setHint(E.tool === 'split' ? 'Drag a line across one or more panels to cut them. It snaps straight near 0° / 90°.' : E.tool === 'panel' ? 'Drag to draw a new panel. Shift: square.' : ''); },
    down, move, up, dbl, hover: hoverAt, key, overlay, side,
  };
}

export function icon(kind) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '16'); svg.setAttribute('height', '16'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.6'); svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = ({
    rows: '<rect x="2" y="2" width="12" height="12"/><path d="M2 8h12"/>',
    cols: '<rect x="2" y="2" width="12" height="12"/><path d="M8 2v12"/>',
    dup: '<rect x="5" y="5" width="9" height="9"/><path d="M11 5V2H2v9h3"/>',
    rect: '<rect x="2" y="3.5" width="12" height="9"/>',
    trash: '<path d="M3 4h10M6 4V2h4v2M4.5 4l1 10h5l1-10"/>',
    oval: '<ellipse cx="8" cy="8" rx="6.5" ry="4.5"/>', box: '<rect x="2" y="4" width="12" height="8" rx="2.5"/>',
    cloud: '<path d="M4 11a2.5 2.5 0 0 1 0-5 3 3 0 0 1 5.5-1A2.5 2.5 0 0 1 12.5 11z"/>',
    burst: '<path d="M8 1.5l1.6 3.4 3.6-1-1.6 3.3 3 2-3.6.6.4 3.7-3.4-1.8L4.6 14l.4-3.7-3.6-.6 3-2L2.8 4.4l3.6 1z"/>',
    whisper: '<ellipse cx="8" cy="8" rx="6.5" ry="4.5" stroke-dasharray="2 2"/>', caption: '<rect x="1.5" y="4.5" width="13" height="7"/>',
    chain: '<path d="M7 9.5l2-3M5.5 11.5a2.5 2.5 0 0 1-1.8-4.2l1.6-1.6a2.5 2.5 0 0 1 3.6 0M10.5 4.5a2.5 2.5 0 0 1 1.8 4.2l-1.6 1.6a2.5 2.5 0 0 1-3.6 0"/>',
    flip: '<path d="M8 2v12M6 4L2 8l4 4zM10 4l4 4-4 4z"/>', fill: '<rect x="2" y="2" width="12" height="12"/><path d="M2 2l12 12M14 2L2 14"/>',
    fit: '<rect x="2" y="2" width="12" height="12"/><rect x="5" y="4.5" width="6" height="7"/>', rot: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3"/>',
    text: '<path d="M3 4V3h10v1M8 3v10M6 13h4"/>',
  })[kind] || '';
  return svg;
}

/** Row / column guides: faint cyan cells (shared with Assemble). */
export function drawGrid(ctx, E) {
  const s = E.s, G = s.guides;
  if (!G?.show || (!(G.cols > 0) && !(G.rows > 0))) return;
  const gg = gridGuides(s), z = E.view.z, m = s.margin;
  const cols = gg.cols.length ? gg.cols : [[m, s.pageW - m]], rows = gg.rows.length ? gg.rows : [[m, s.pageH - m]];
  ctx.save();
  ctx.fillStyle = 'rgba(0,190,255,.06)'; ctx.strokeStyle = 'rgba(0,170,240,.75)'; ctx.lineWidth = 1 / z; ctx.setLineDash([10 / z, 6 / z]);
  for (const [x0, x1] of cols) for (const [y0, y1] of rows) { ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); }
  ctx.restore();
}

function roundPts(pn) { pn.pts = pn.pts.map((q) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 })); }
/** Does the segment ab run through the panel (cross an edge, or lie inside it)? */
function crossesPanel(pts, a, b) {
  if (contains(pts, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })) return true;
  const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for (let i = 0; i < pts.length; i++) {
    const c = pts[i], d = pts[(i + 1) % pts.length];
    if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
  }
  return false;
}
// exported for tests
export const _test = { crossesPanel };
void uid; void selectEl; void modal;
