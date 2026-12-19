// Panel layout presets. Cells are polygons in a unit square (the page area inside the margin);
// gutters are opened up between neighbouring cells when a layout is applied.

import { inset } from './geom.js';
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
];

const onEdge = (a, b) => ['x', 'y'].some((k) => [0, 1].some((v) => Math.abs(a[k] - v) < 1e-6 && Math.abs(b[k] - v) < 1e-6));

/** Panel polygons for a preset on this project's page. */
export function applyCells(cells, s) {
  const m = s.margin, g = s.linked ? s.margin : s.gutter;
  const W = s.pageW - 2 * m, H = s.pageH - 2 * m;
  return cells.map((cell) => {
    const pts = cell.map((p) => ({ x: m + p.x * W, y: m + p.y * H }));
    return inset(pts, cell.map((p, i) => (onEdge(p, cell[(i + 1) % cell.length]) ? 0 : g / 2))).map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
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
