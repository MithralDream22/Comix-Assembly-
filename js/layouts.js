// Panel layout presets. Cells are polygons in a unit square (the page area inside the margin);
// gutters are opened up between neighbouring cells when a layout is applied.

import { inset, centroid } from './geom.js';
import { newPanel } from './store.js';
import { confirm, clone } from './util.js';
import { gutterAcross } from './render.js';
import { lsGet, lsSet, uid } from './util.js';

const R = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
/** rows: [cols|[w,w,...]], heights: relative row heights */
function rows(spec, heights) {
  const hs = heights || spec.map(() => 1), H = hs.reduce((a, b) => a + b, 0);
  const cells = [];
  let y = 0;
  spec.forEach((cols, r) => {
    const ws = Array.isArray(cols) ? cols : Array(cols).fill(1), W = ws.reduce((a, b) => a + b, 0);
    const y1 = y + hs[r] / H;
    let x = 0;
    ws.forEach((w) => { const x1 = x + w / W; cells.push(R(x, y, x1, y1)); x = x1; });
    y = y1;
  });
  return cells;
}

/** A band between two (possibly slanted) lines — top: [yLeft, yRight], bottom: [yLeft, yRight] — cut by
 *  dividers given as [xTop, xBottom] (slanted when they differ). */
function band(top, bottom, dividers = []) {
  const yAt = (l, x) => l[0] + (l[1] - l[0]) * x;
  // where a divider (xTop at the top line, xBottom at the bottom line) meets each line
  const xs = [[0, 0], ...dividers, [1, 1]];
  const cells = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const [a0, a1] = xs[i], [b0, b1] = xs[i + 1];
    cells.push([{ x: a0, y: yAt(top, a0) }, { x: b0, y: yAt(top, b0) }, { x: b1, y: yAt(bottom, b1) }, { x: a1, y: yAt(bottom, a1) }]);
  }
  return cells;
}

export const PRESETS = [
  { id: 'splash', name: 'Splash', cells: [R(0, 0, 1, 1)] },
  { id: 't2', name: '2 tiers', cells: rows([1, 1]) },
  { id: 't3', name: '3 tiers', cells: rows([1, 1, 1]) },
  { id: 't4', name: '4 tiers', cells: rows([1, 1, 1, 1]) },
  { id: 'g4', name: 'Grid of 4', cells: rows([2, 2]) },
  { id: 'g6', name: 'Six-panel', cells: rows([2, 2, 2]) },
  { id: 'g9', name: 'Nine-panel', cells: rows([3, 3, 3]) },
  { id: 'r212', name: '2 · 1 · 2', cells: rows([2, 1, 2]) },
  { id: 'r121', name: '1 · 2 · 1', cells: rows([1, 2, 1]) },
  { id: 'r232', name: '2 · 3 · 2', cells: rows([2, 3, 2]) },
  { id: 'bigtop', name: 'Big top', cells: rows([1, 2], [1.3, 1]) },
  { id: 'bigbottom', name: 'Big bottom', cells: rows([2, 1], [1, 1.3]) },
  { id: 'wideleft', name: 'Wide · narrow', cells: rows([[2, 1], [1, 2], [2, 1]]) },
  { id: 'col3', name: 'Tall left + 3', cells: [R(0, 0, 0.55, 1), R(0.55, 0, 1, 1 / 3), R(0.55, 1 / 3, 1, 2 / 3), R(0.55, 2 / 3, 1, 1)] },
  { id: 'cols3', name: '3 columns', cells: rows([3]) },
  { id: 'slant', name: 'Slanted tiers', cells: [
    [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.28 }, { x: 0, y: 0.38 }],
    [{ x: 0, y: 0.38 }, { x: 0.55, y: 0.32 }, { x: 0.45, y: 0.7 }, { x: 0, y: 0.7 }],
    [{ x: 0.55, y: 0.32 }, { x: 1, y: 0.28 }, { x: 1, y: 0.66 }, { x: 0.45, y: 0.7 }],
    [{ x: 0, y: 0.7 }, { x: 1, y: 0.66 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
  ] },
  { id: 'action', name: 'Action split', cells: [
    [{ x: 0, y: 0 }, { x: 0.62, y: 0 }, { x: 0.38, y: 0.5 }, { x: 0, y: 0.5 }],
    [{ x: 0.62, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.5 }, { x: 0.38, y: 0.5 }],
    R(0, 0.5, 1, 1),
  ] },
  { id: 'diag2', name: 'Diagonal split', cells: [...band([0, 0], [0.62, 0.38]), ...band([0.62, 0.38], [1, 1])] },
  { id: 'slash2', name: 'Slashed columns', cells: band([0, 0], [1, 1], [[0.6, 0.4]]) },
  { id: 'slash3', name: 'Three slashes', cells: band([0, 0], [1, 1], [[0.4, 0.28], [0.72, 0.6]]) },
  { id: 'zigzag', name: 'Zig-zag tiers', cells: [...band([0, 0], [0.28, 0.38]), ...band([0.28, 0.38], [0.7, 0.6]), ...band([0.7, 0.6], [1, 1])] },
  { id: 'splittiers', name: 'Split tiers', cells: [
    ...band([0, 0], [1 / 3, 1 / 3], [[0.56, 0.44]]), ...band([1 / 3, 1 / 3], [2 / 3, 2 / 3], [[0.4, 0.6]]), ...band([2 / 3, 2 / 3], [1, 1], [[0.56, 0.44]]),
  ] },
  { id: 'cross', name: 'Cross cut', cells: [
    [{ x: 0, y: 0 }, { x: 0.55, y: 0 }, { x: 0.5, y: 0.5 }, { x: 0, y: 0.45 }],
    [{ x: 0.55, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.55 }, { x: 0.5, y: 0.5 }],
    [{ x: 0, y: 0.45 }, { x: 0.5, y: 0.5 }, { x: 0.45, y: 1 }, { x: 0, y: 1 }],
    [{ x: 0.5, y: 0.5 }, { x: 1, y: 0.55 }, { x: 1, y: 1 }, { x: 0.45, y: 1 }],
  ] },
  { id: 'wedge', name: 'Wedge + 2', cells: [...band([0, 0], [0.85, 0.6]), ...band([0.85, 0.6], [1, 1], [[0.5, 0.5]])] },
  { id: 'stairs', name: 'Stepped', cells: [
    ...band([0, 0], [0.3, 0.24]), ...band([0.3, 0.24], [0.64, 0.58], [[0.55, 0.45]]), ...band([0.64, 0.58], [1, 1], [[0.36, 0.3], [0.7, 0.64]]),
  ] },
  { id: 'impact', name: 'Impact', cells: [
    ...band([0, 0], [0.22, 0.3], [[0.5, 0.42]]), ...band([0.22, 0.3], [0.78, 0.7]), ...band([0.78, 0.7], [1, 1], [[0.58, 0.5]]),
  ] },
];

const onEdge = (a, b) => ['x', 'y'].some((k) => [0, 1].some((v) => Math.abs(a[k] - v) < 1e-6 && Math.abs(b[k] - v) < 1e-6));

/** Panel polygons for a preset on this project's page. */
export function applyCells(cells, s) {
  const m = s.margin;
  const W = s.pageW - 2 * m, H = s.pageH - 2 * m;
  return cells.map((cell) => {
    const pts = cell.map((p) => ({ x: m + p.x * W, y: m + p.y * H }));
    // half a gutter on each side of an inner edge: the horizontal or vertical gutter, blended for slants
    const d = cell.map((p, i) => (onEdge(p, cell[(i + 1) % cell.length]) ? 0 : gutterAcross(s, pts[i], pts[(i + 1) % pts.length]) / 2));
    return inset(pts, d).map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
  });
}

// ------------------------------------------------------------------ the user's own layouts (shared by all projects)

const KEY = 'comix.layouts.v1';
export const userLayouts = () => lsGet(KEY, []);
/** Saved as positions relative to the page, so they work on any page size. */
export function saveUserLayout(name, panels, s) {
  const list = userLayouts();
  list.push({ id: uid('ul'), name, polys: panels.map((pn) => pn.pts.map((p) => ({ x: p.x / s.pageW, y: p.y / s.pageH }))) });
  lsSet(KEY, list);
}
export function deleteUserLayout(id) { lsSet(KEY, userLayouts().filter((l) => l.id !== id)); }
export const userLayoutPolys = (l, s) => l.polys.map((poly) => poly.map((p) => ({ x: Math.round(p.x * s.pageW * 10) / 10, y: Math.round(p.y * s.pageH * 10) / 10 })));

/** Give a page a new set of panels. Descriptions, shots, dialogue and art carry over by panel number;
 *  asks first when panels with content would be lost. `before` runs right before the change (undo). */
export async function applyLayoutToPage(page, polys, before = () => {}) {
  const old = page.panels;
  const lost = old.slice(polys.length).filter((pn) => (pn.notes || '').trim() || (pn.dialogue || '').trim() || pn.imgs.length);
  if (lost.length && !(await confirm('Replace the layout?', `The new layout has fewer panels. ${lost.length} panel${lost.length > 1 ? 's' : ''} with writing or images will be removed (you can undo this).`, 'Replace'))) return false;
  before();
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
  return true;
}
