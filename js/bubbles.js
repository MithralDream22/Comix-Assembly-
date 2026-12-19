// Speech bubbles. A bubble GROUP is one vector layer: every bubble, tail and connector in it is drawn as
// a single shape (all outlines first at double width, then all fills on top), so chained bubbles join
// cleanly whether they are linked by a thin trail or merged into one another.
// Shape geometry adapted from NAI Dreamweaver Studio's speech bubbles.

import { uid, clamp, makeCanvas } from './util.js';
import { inset, tracePath } from './geom.js';

export const SHAPES = [['oval', '◯', 'Oval'], ['round', '▢', 'Rounded box'], ['cloud', '☁', 'Thought cloud'], ['burst', '✸', 'Shout / burst'], ['whisper', '◌', 'Whisper (dashed)'], ['rect', '▭', 'Caption box']];
export const FONTS = ['Comic Neue', 'Patrick Hand', 'Kalam', 'Bangers'];

export function newBubble(x, y, style, text = '') {
  const shape = style.shape || 'oval';
  return {
    id: uid('bb'), x: Math.round(x), y: Math.round(y), text, wrap: Math.round(style.size * 9),
    shape, font: style.font, size: style.size, bold: !!style.bold, italic: !!style.italic, color: style.color, align: 'center', pad: 0.5,
    tail: { on: shape !== 'rect', x: null, y: null, w: 1, curve: 0.3 },
  };
}
export function newGroup(bubble, st, place = 'above') {
  return { id: uid('bg'), place, panel: null, match: false, fill: st.fill, stroke: st.stroke, strokeW: st.strokeW, bubbles: [bubble], links: [] };
}

// ------------------------------------------------------------------ text layout

export const fontOf = (b) => `${b.italic ? 'italic ' : ''}${b.bold ? 700 : 400} ${b.size}px "${b.font}", "Comic Neue", sans-serif`;
const mctx = makeCanvas(4, 4).getContext('2d');
const layoutCache = new Map();
export function layout(b) {
  const key = fontOf(b) + '|' + b.wrap + '|' + b.text;
  const hit = layoutCache.get(key);
  if (hit) return hit;
  mctx.font = fontOf(b);
  const maxW = Math.max(b.size * 1.5, b.wrap);
  const lines = [];
  for (const para of String(b.text || '').split('\n')) {
    const words = para.split(/ +/);
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (line && mctx.measureText(t).width > maxW) { lines.push(line); line = w; } else line = t;
    }
    lines.push(line);
  }
  const lh = b.size * 1.16;
  const widths = lines.map((l) => mctx.measureText(l).width);
  const w = Math.max(b.size * 1.2, ...widths), hh = Math.max(lh, lines.length * lh);
  const L = { lines, widths, lh, w, h: hh, fs: b.size };
  if (layoutCache.size > 400) layoutCache.clear();
  layoutCache.set(key, L);
  return L;
}
export function clearLayoutCache() { layoutCache.clear(); }

// ------------------------------------------------------------------ bubble body

const seeded = (i) => { const s = Math.sin(i * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };
/** Shape of one bubble, relative to its centre: {ext, path(ctx), edge(ux,uy)} */
export function body(b) {
  const L = layout(b), P = b.pad * L.fs;
  if (b.shape === 'round' || b.shape === 'rect') {
    const w = L.w + P * (b.shape === 'rect' ? 1.2 : 2), hh = L.h + P * (b.shape === 'rect' ? 1.2 : 2);
    const r = b.shape === 'rect' ? 2 : Math.min(hh / 2, w / 2, L.fs * 0.9);
    return { ext: { x: w / 2, y: hh / 2 }, L, path: (x) => { x.roundRect ? x.roundRect(-w / 2, -hh / 2, w, hh, r) : x.rect(-w / 2, -hh / 2, w, hh); }, edge: (ux, uy) => { const t = Math.min((w / 2) / Math.abs(ux || 1e-6), (hh / 2) / Math.abs(uy || 1e-6)); return { x: ux * t, y: uy * t }; } };
  }
  const k = b.shape === 'cloud' ? 1.04 : 1;
  const rx = Math.max(L.fs * 0.9, (L.w / 2) * 1.2 * k + P), ry = Math.max(L.fs * 0.8, (L.h / 2) * 1.32 * k + P);
  const edge = (ux, uy) => { const t = 1 / Math.sqrt((ux / rx) ** 2 + (uy / ry) ** 2); return { x: ux * t, y: uy * t }; };
  const per = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
  if (b.shape === 'cloud') {
    const n = clamp(Math.round(per / (L.fs * 1.15)), 8, 30);
    return {
      ext: { x: rx * 1.14, y: ry * 1.14 }, L, edge, rx, ry,
      path: (x) => {
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * Math.PI * 2, p = { x: Math.cos(a) * rx, y: Math.sin(a) * ry };
          if (!i) { x.moveTo(p.x, p.y); continue; }
          const am = ((i - 0.5) / n) * Math.PI * 2, kk = 1.22 + seeded(i) * 0.08;
          x.quadraticCurveTo(Math.cos(am) * rx * kk, Math.sin(am) * ry * kk, p.x, p.y);
        }
        x.closePath();
      },
    };
  }
  if (b.shape === 'burst') {
    const n = clamp(Math.round(per / (L.fs * 0.95)), 10, 34);
    return {
      ext: { x: rx * 1.42, y: ry * 1.42 }, L, edge, rx, ry, sharp: true,
      path: (x) => {
        for (let i = 0; i < n * 2; i++) {
          const a = (i / (n * 2)) * Math.PI * 2, kk = i % 2 ? 1.0 : 1.26 + seeded(i) * 0.16;
          const p = { x: Math.cos(a) * rx * kk, y: Math.sin(a) * ry * kk };
          i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y);
        }
        x.closePath();
      },
    };
  }
  return { ext: { x: rx, y: ry }, L, edge, rx, ry, path: (x) => { x.moveTo(rx, 0); x.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); } };
}

// ------------------------------------------------------------------ tails (scaled by the bubble's size)

/** Tail tip relative to the bubble centre. Until the user drags it, it grows and shrinks with the bubble. */
export function tailTip(b, bd = body(b)) {
  if (b.tail.x != null) return { x: b.tail.x, y: b.tail.y };
  const m = Math.min(bd.ext.x, bd.ext.y);
  return { x: bd.ext.x * 0.32 * (b.tail.side || 1), y: bd.ext.y + m * 0.85 };
}
export const tailBase = (b, bd = body(b)) => Math.max(6, Math.min(bd.ext.x, bd.ext.y) * 0.62 * (b.tail.w ?? 1));
function tailPiece(b, bd) {
  if (!b.tail.on) return null;
  const T = tailTip(b, bd), len = Math.hypot(T.x, T.y);
  if (len < 1) return null;
  const ux = T.x / len, uy = T.y / len, e = bd.edge(ux, uy);
  if (Math.hypot(e.x, e.y) >= len - 2) return null; // tip inside the bubble
  if (b.shape === 'cloud') {
    const d = { x: T.x - e.x, y: T.y - e.y }, m = Math.min(bd.ext.x, bd.ext.y);
    return { circles: [0.2, 0.55, 0.9].map((t, i) => ({ x: e.x + d.x * t, y: e.y + d.y * t, r: m * (0.2 - i * 0.055) })) };
  }
  const w = tailBase(b, bd), px = -uy, py = ux;
  const b1 = { x: px * w / 2, y: py * w / 2 }, b2 = { x: -px * w / 2, y: -py * w / 2 };
  const bend = (b.tail.curve ?? 0.3) * len * 0.35;
  const c1 = { x: (b1.x + T.x) / 2 + px * bend, y: (b1.y + T.y) / 2 + py * bend };
  const c2 = { x: (b2.x + T.x) / 2 + px * bend, y: (b2.y + T.y) / 2 + py * bend };
  return { path: (x) => { x.moveTo(b1.x, b1.y); x.quadraticCurveTo(c1.x, c1.y, T.x, T.y); x.quadraticCurveTo(c2.x, c2.y, b2.x, b2.y); x.closePath(); } };
}

// ------------------------------------------------------------------ connectors between bubbles

/** Width of a connector at its ends and at its waist. trail = a thin neck; merge = the bubbles fuse. */
function connector(A, bA, B, bB, type) {
  const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
  if (len < 1) return null;
  const ux = dx / len, uy = dy / len, px = -uy, py = ux;
  const mA = Math.min(bA.ext.x, bA.ext.y), mB = Math.min(bB.ext.x, bB.ext.y), m = Math.min(mA, mB);
  // the waist: a trail is a slim band (a little slimmer the further apart), a merge stays broad
  const eA = bA.edge(ux, uy), eB = bB.edge(-ux, -uy);
  const gap = Math.max(0, len - Math.hypot(eA.x, eA.y) - Math.hypot(eB.x, eB.y));
  const waist = type === 'merge' ? m * 0.62 : Math.max(m * 0.14, m * 0.24 - gap * 0.03);
  const endW = type === 'merge' ? m * 0.75 : Math.min(m * 0.42, waist * 1.5);
  const mid = { x: (A.x + eA.x + B.x + eB.x) / 2, y: (A.y + eA.y + B.y + eB.y) / 2 };
  const a1 = { x: A.x + px * endW, y: A.y + py * endW }, a2 = { x: A.x - px * endW, y: A.y - py * endW };
  const b1 = { x: B.x + px * endW, y: B.y + py * endW }, b2 = { x: B.x - px * endW, y: B.y - py * endW };
  // control points pull the sides in towards the waist
  const k = 2 * waist - endW; // a quadratic through the waist at t = .5
  const c1 = { x: mid.x + px * k, y: mid.y + py * k }, c2 = { x: mid.x - px * k, y: mid.y - py * k };
  return { path: (x) => { x.moveTo(a1.x, a1.y); x.quadraticCurveTo(c1.x, c1.y, b1.x, b1.y); x.lineTo(b2.x, b2.y); x.quadraticCurveTo(c2.x, c2.y, a2.x, a2.y); x.closePath(); }, abs: true };
}

// ------------------------------------------------------------------ drawing

/** All pieces of a group in page coordinates: [{path, at:{x,y}|null, dashed, sharp}] */
function pieces(g) {
  const out = [], bodies = new Map();
  for (const b of g.bubbles) bodies.set(b.id, body(b));
  for (const ln of g.links || []) {
    const A = g.bubbles.find((b) => b.id === ln.a), B = g.bubbles.find((b) => b.id === ln.b);
    if (!A || !B) continue;
    const c = connector(A, bodies.get(A.id), B, bodies.get(B.id), ln.type);
    if (c) out.push({ path: c.path, at: null });
  }
  for (const b of g.bubbles) {
    const bd = bodies.get(b.id);
    out.push({ path: bd.path, at: b, dashed: b.shape === 'whisper', sharp: bd.sharp });
    const t = tailPiece(b, bd);
    if (t?.path) out.push({ path: t.path, at: b });
    if (t?.circles) for (const q of t.circles) out.push({ path: (x) => { x.moveTo(q.x + q.r, q.y); x.arc(q.x, q.y, q.r, 0, Math.PI * 2); }, at: b });
  }
  return { list: out, bodies };
}
const ensureFont = (b) => { try { if (document.fonts && !document.fonts.check(fontOf(b))) document.fonts.load(fontOf(b)).then(() => { clearLayoutCache(); fontListeners.forEach((f) => f()); }); } catch { /* ignore */ } };
const fontListeners = new Set();
export const onFontLoaded = (fn) => { fontListeners.add(fn); return () => fontListeners.delete(fn); };

export function groupBounds(g) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of g.bubbles) {
    const bd = body(b), T = b.tail.on ? tailTip(b, bd) : { x: 0, y: 0 };
    x0 = Math.min(x0, b.x - bd.ext.x, b.x + T.x); x1 = Math.max(x1, b.x + bd.ext.x, b.x + T.x);
    y0 = Math.min(y0, b.y - bd.ext.y, b.y + T.y); y1 = Math.max(y1, b.y + bd.ext.y, b.y + T.y);
  }
  const m = (g.strokeW || 0) * 2 + 6;
  return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
}

/** Draw a group into ctx (page coordinates). opts.skipText: bubble id whose text is being edited. */
export function drawGroup(ctx, g, opts = {}) {
  if (!g.bubbles.length) return;
  for (const b of g.bubbles) ensureFont(b);
  const { list } = pieces(g);
  const run = (pc, fn) => { ctx.save(); if (pc.at) ctx.translate(pc.at.x, pc.at.y); ctx.beginPath(); pc.path(ctx); fn(pc); ctx.restore(); };
  if (g.strokeW > 0) {
    ctx.strokeStyle = g.stroke; ctx.lineWidth = g.strokeW * 2;
    for (const pc of list) run(pc, () => {
      ctx.lineJoin = pc.sharp ? 'miter' : 'round'; ctx.miterLimit = 6;
      ctx.setLineDash(pc.dashed ? [g.strokeW * 3.5, g.strokeW * 2.5] : []);
      ctx.stroke();
    });
  }
  ctx.fillStyle = g.fill;
  for (const pc of list) run(pc, () => ctx.fill());
  for (const b of g.bubbles) if (b.id !== opts.skipText) drawText(ctx, b);
}
function drawText(ctx, b) {
  const L = layout(b);
  ctx.save();
  ctx.font = fontOf(b); ctx.fillStyle = b.color; ctx.textBaseline = 'middle';
  ctx.textAlign = b.align === 'left' ? 'left' : 'center';
  const top = b.y - L.h / 2 + L.lh / 2;
  L.lines.forEach((ln, i) => ctx.fillText(ln, b.align === 'left' ? b.x - L.w / 2 : b.x, top + i * L.lh));
  ctx.restore();
}

/** A bubble group placed under the panel stencil: clipped to its panel, optionally flush with the border. */
export function drawGroupInPanel(ctx, g, panelPts, borderW, opts = {}) {
  if (!g.match) {
    ctx.save(); tracePath(ctx, panelPts); ctx.clip(); drawGroup(ctx, g, opts); ctx.restore();
    return;
  }
  // "Edge meets the panel border": drawn after the borders. The bubble is cut at the panel's outer
  // edge and gets its own outline there, so where it reaches the frame its edge IS the frame line,
  // in the bubble's line weight, instead of the bubble sliding underneath the border.
  const sc = Math.hypot(ctx.getTransform().a, ctx.getTransform().b) || 1;
  const B = groupBounds(g);
  const G = makeCanvas(B.w * sc, B.h * sc), gx = G.getContext('2d');
  gx.scale(sc, sc); gx.translate(-B.x, -B.y);
  drawGroup(gx, g, opts);
  const S = makeCanvas(G.width, G.height), sx = S.getContext('2d');
  sx.drawImage(G, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = g.stroke; sx.fillRect(0, 0, S.width, S.height);
  const inner = inset(panelPts, Math.max(0.5, g.strokeW));
  ctx.save(); tracePath(ctx, panelPts); ctx.clip(); ctx.drawImage(S, B.x, B.y, B.w, B.h); ctx.restore();
  ctx.save(); tracePath(ctx, inner); ctx.clip(); ctx.drawImage(G, B.x, B.y, B.w, B.h); ctx.restore();
  void borderW;
}

// ------------------------------------------------------------------ hit testing

const hctx = makeCanvas(2, 2).getContext('2d');
/** Topmost bubble under p in a group, or null. */
export function hitBubble(g, p) {
  for (let i = g.bubbles.length - 1; i >= 0; i--) {
    const b = g.bubbles[i], bd = body(b);
    hctx.setTransform(1, 0, 0, 1, 0, 0); hctx.beginPath(); bd.path(hctx);
    if (hctx.isPointInPath(p.x - b.x, p.y - b.y)) return b;
  }
  return null;
}
export function hitTailTip(g, p, r) {
  for (const b of g.bubbles) {
    if (!b.tail.on) continue;
    const T = tailTip(b);
    if (Math.hypot(p.x - b.x - T.x, p.y - b.y - T.y) <= r) return b;
  }
  return null;
}
/** Where the right-edge "width" handle of a bubble sits. */
export function wrapHandle(b) { const bd = body(b); return { x: b.x + bd.ext.x, y: b.y }; }
