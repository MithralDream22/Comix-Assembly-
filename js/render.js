// Draws a page: page colour → each panel (fill, images, bubbles under the stencil, all clipped to the
// panel) → panel borders → bubbles above the stencil.

import { tracePath } from './geom.js';
import { imageOf } from './store.js';
import { drawGroup, drawGroupInPanel } from './bubbles.js';
import { makeCanvas } from './util.js';

/** Gutters: x = between panels side by side (the vertical gutter strips), y = between rows. */
export const gutterXY = (s) => (s.linked ? { x: s.margin, y: s.margin } : { x: s.gutter, y: s.gutterY ?? s.gutter });
/** The gutter across an edge whose unit normal is (nx, ny): x for upright edges, y for level ones, blended for slants. */
export const gutterFor = (s, nx, ny) => { const g = gutterXY(s); return g.x * nx * nx + g.y * ny * ny; };
/** The gutter across a cut from a to b. */
export const gutterAcross = (s, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; return gutterFor(s, -dy / L, dx / L); };
export const gutterOf = (s) => gutterXY(s).x;
/** For labels: "70" or "70 × 50" (vertical × horizontal). */
export const gutterLabel = (s) => { const g = gutterXY(s); return g.x === g.y ? String(g.x) : `${g.x} ↔ · ${g.y} ↕`; };

/** Row and column guides: the cell edges of an even grid inside the margin, cells spaced by the gutter. */
export function gridGuides(s) {
  const G = s.guides || {}, m = s.margin, gg = gutterXY(s);
  const cells = (n, from, len, g) => {
    if (!(n > 0)) return [];
    const c = (len - (n - 1) * g) / n, out = [];
    for (let k = 0; k < n; k++) { const a = from + k * (c + g); out.push([a, a + c]); }
    return out;
  };
  return { cols: cells(G.cols, m, s.pageW - 2 * m, gg.x), rows: cells(G.rows, m, s.pageH - 2 * m, gg.y) };
}

export function drawImg(ctx, project, im, alpha = 1) {
  const img = imageOf(project, im.asset), a = project.assets[im.asset];
  if (!a) return;
  ctx.save();
  ctx.translate(im.x, im.y); ctx.rotate(im.rot || 0); ctx.scale((im.flip ? -1 : 1) * im.s, im.s);
  ctx.globalAlpha = alpha * (im.opacity ?? 1);
  if (img) ctx.drawImage(img, -a.w / 2, -a.h / 2, a.w, a.h);
  else { ctx.fillStyle = 'rgba(128,128,128,.35)'; ctx.fillRect(-a.w / 2, -a.h / 2, a.w, a.h); }
  ctx.restore();
}

/** Which panel a "below the stencil" group belongs to. */
export function groupPanel(page, g) {
  if (g.place !== 'below') return null;
  return page.panels.find((p) => p.id === g.panel) || null;
}

export function renderPage(ctx, project, page, opts = {}) {
  const s = project.settings;
  ctx.save();
  ctx.fillStyle = s.pageColor; ctx.fillRect(0, 0, s.pageW, s.pageH);
  for (const pn of page.panels) {
    ctx.save();
    tracePath(ctx, pn.pts); ctx.clip();
    ctx.fillStyle = pn.color || s.panelColor; ctx.fill();
    if (!opts.planOnly) for (const im of pn.imgs) drawImg(ctx, project, im);
    ctx.restore();
    if (!opts.planOnly) for (const g of page.groups) if (!g.match && groupPanel(page, g) === pn) drawGroupInPanel(ctx, g, pn.pts, s.borderW, { skipText: opts.editText });
  }
  if (s.borderW > 0) {
    ctx.strokeStyle = s.borderColor; ctx.lineWidth = s.borderW * 2; ctx.lineJoin = 'miter';
    for (const pn of page.panels) { ctx.save(); tracePath(ctx, pn.pts); ctx.clip(); ctx.stroke(); ctx.restore(); }
  }
  // under the stencil, but with the bubble's edge on the panel border: drawn over the border line
  if (!opts.planOnly) for (const g of page.groups) { const pn = g.match && groupPanel(page, g); if (pn) drawGroupInPanel(ctx, g, pn.pts, s.borderW, { skipText: opts.editText }); }
  if (!opts.planOnly) for (const g of page.groups) if (g.place !== 'below' || !groupPanel(page, g)) drawGroup(ctx, g, { skipText: opts.editText });
  ctx.restore();
}

/** Full-size (or scaled) page on its own canvas, for export and thumbnails. */
export function renderToCanvas(project, page, scale = 1, opts = {}) {
  const s = project.settings;
  const cv = makeCanvas(s.pageW * scale, s.pageH * scale), ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(cv.width / s.pageW, cv.height / s.pageH);
  renderPage(ctx, project, page, opts);
  return cv;
}
export function renderThumb(project, page, maxW = 260) {
  return renderToCanvas(project, page, Math.min(1, maxW / project.settings.pageW));
}
