// A page's planning texts as Markdown, and a "script sheet": the page preview and its script side by side
// in one image.

import { SHOTS, STATUSES } from './store.js';
import { renderPage } from './render.js';
import { bounds, centroid, contains } from './geom.js';
import { makeCanvas, toast } from './util.js';

const shotName = (code) => SHOTS.find(([c]) => c === code)?.[1] || '';

/**
 * Draw a panel's shot type in a pill next to its number circle (centre `at`, radius r, panel bounds b).
 * The full name is used when it fits at a readable size (no smaller than minFs): first to the right of
 * the number, then centred under it. Only when neither fits does it fall back to the short code.
 */
export function drawShotPill(ctx, code, at, r, fs, b, minFs, pad, fill = 'rgba(255,255,255,.92)') {
  const full = shotName(code) || code;
  const font = (f) => `800 ${f}px system-ui, sans-serif`;
  const widthAt = (t, f) => { ctx.font = font(f); return ctx.measureText(t).width + f * 0.8; };
  const fit = (t, maxW) => { const w = widthAt(t, fs); if (w <= maxW) return fs; const f = fs * (maxW / w); return f >= minFs ? f : 0; };
  const rightX = at.x + r + pad, rightW = b.x1 - rightX - pad;
  const belowW = 2 * Math.min(at.x - b.x, b.x1 - at.x) - 2 * pad;
  let text = full, f = fit(full, rightW), place = 'right';
  if (!f) { f = fit(full, belowW); place = 'below'; }
  if (!f) { text = code; f = fs; place = 'right'; }
  const w = widthAt(text, f), hh = f * 1.4;
  const x = place === 'right' ? rightX : at.x - w / 2;
  const y = place === 'right' ? at.y - hh / 2 : at.y + r + pad;
  ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, hh, hh / 2) : ctx.rect(x, y, w, hh); ctx.fill();
  ctx.fillStyle = 'rgba(40,30,90,.95)'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + f * 0.4, y + hh / 2 + f * 0.05);
  return text;
}
const statusName = (id) => STATUSES.find(([s]) => s === id)?.[1] || id;
/** Dialogue lines → [{who, text}] ("NAME: line"; anything else is the line itself). */
export function dialogueLines(pn) {
  return String(pn.dialogue || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^([^:]{1,30}):\s*(.+)$/.exec(l);
    return m ? { who: m[1].trim(), text: m[2].trim() } : { who: '', text: l };
  });
}

// ------------------------------------------------------------------ Markdown

export function pageMarkdown(project, page, { heading = 1 } = {}) {
  const H = (n) => '#'.repeat(Math.min(6, heading + n - 1)) + ' ';
  const num = project.pages.indexOf(page) + 1;
  const out = [`${H(1)}Page ${num}${page.name && page.name !== 'Page ' + num ? ` — ${page.name}` : ''}`, ''];
  out.push(`*${page.panels.length} panel${page.panels.length === 1 ? '' : 's'} · ${statusName(page.status)}*`, '');
  if (page.notes?.trim()) out.push(page.notes.trim(), '');
  page.panels.forEach((pn, i) => {
    const shot = shotName(pn.shot);
    out.push(`${H(2)}Panel ${i + 1}${shot ? ` — ${shot}` : ''}`, '');
    if (pn.notes?.trim()) out.push(pn.notes.trim(), '');
    const lines = dialogueLines(pn);
    if (lines.length) { for (const l of lines) out.push(l.who ? `- **${l.who}:** ${l.text}` : `- ${l.text}`); out.push(''); }
    if (!shot && !pn.notes?.trim() && !lines.length) out.push('*(nothing planned yet)*', '');
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
export function comicMarkdown(project, pages = project.pages) {
  const head = [`# ${project.name}`, ''];
  if (project.description?.trim()) head.push(project.description.trim(), '');
  return head.join('\n') + '\n' + pages.map((pg) => pageMarkdown(project, pg, { heading: 2 })).join('\n---\n\n');
}
export async function copyText(text, what = 'Script') {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast(what + ' copied to the clipboard');
}

// ------------------------------------------------------------------ panel numbers on a page preview

export function drawPanelNumbers(ctx, page, pageW, corner = true, size = 0.022) {
  const r0 = pageW * size;
  page.panels.forEach((pn, i) => {
    const b = bounds(pn.pts), c = centroid(pn.pts), at0 = contains(pn.pts, c) ? c : pn.pts[0];
    const r = Math.min(r0, b.w / 3, b.h / 3);
    // in the panel's top-left corner, where it covers the least art and lettering
    const tl = pn.pts.reduce((m, q) => (q.x + q.y < m.x + m.y ? q : m), pn.pts[0]);
    const at = corner ? { x: tl.x + r * 1.45, y: tl.y + r * 1.45 } : at0;
    ctx.save();
    ctx.fillStyle = 'rgba(40,30,90,.88)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = r * 0.12;
    ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `800 ${r * 1.1}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), at.x, at.y + r * 0.05);
    if (pn.shot) {
      const fs = r * 0.62;
      drawShotPill(ctx, pn.shot, at, r, fs, b, fs * 0.7, r * 0.15, 'rgba(255,255,255,.94)');
    }
    ctx.restore();
  });
}

// ------------------------------------------------------------------ script sheet

/** Page preview (with panel numbers) on the left, the page's script on the right, as one canvas. */
export function scriptSheet(project, page, { previewH = 1800, numbers = true, art = true } = {}) {
  const s = project.settings, k = previewH / s.pageH, pw = Math.round(s.pageW * k);
  const pad = Math.round(previewH * 0.04), colW = Math.round(Math.max(900, pw * 0.95));
  const fs = Math.round(previewH * 0.0175), lh = fs * 1.42, font = 'system-ui, "Noto Sans", "DejaVu Sans", sans-serif';
  // lay the text out first, so the image can grow taller than the page when the script is long
  const mc = makeCanvas(4, 4).getContext('2d');
  const blocks = [];
  const wrap = (text, f, maxW) => {
    mc.font = f;
    const lines = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const w of para.split(/ +/)) { const t = line ? line + ' ' + w : w; if (line && mc.measureText(t).width > maxW) { lines.push(line); line = w; } else line = t; }
      lines.push(line);
    }
    return lines;
  };
  const num = project.pages.indexOf(page) + 1;
  const add = (kind, text, opts = {}) => blocks.push({ kind, text, ...opts });
  add('title', `${project.name} — Page ${num}${page.name && page.name !== 'Page ' + num ? ': ' + page.name : ''}`);
  add('meta', `${page.panels.length} panel${page.panels.length === 1 ? '' : 's'} · ${statusName(page.status)}`);
  if (page.notes?.trim()) add('notes', page.notes.trim());
  page.panels.forEach((pn, i) => {
    add('panel', String(i + 1), { shot: shotName(pn.shot), code: pn.shot });
    if (pn.notes?.trim()) add('desc', pn.notes.trim());
    for (const l of dialogueLines(pn)) add('line', l.text, { who: l.who });
    if (!pn.shot && !pn.notes?.trim() && !dialogueLines(pn).length) add('meta', '(nothing planned yet)');
  });
  const F = {
    title: `800 ${fs * 1.5}px ${font}`, meta: `italic 400 ${fs * 0.9}px ${font}`, notes: `400 ${fs}px ${font}`,
    panel: `800 ${fs * 1.15}px ${font}`, desc: `400 ${fs}px ${font}`, line: `400 ${fs}px ${font}`, who: `800 ${fs}px ${font}`,
  };
  const textW = colW - pad;
  let y = pad;
  for (const bl of blocks) {
    if (bl.kind === 'panel') { y += fs * 1.0; bl.y = y; y += fs * 2.0; continue; }
    const indent = bl.kind === 'line' ? fs * 1.4 : bl.kind === 'desc' ? fs * 0.2 : 0;
    let whoW = 0;
    if (bl.kind === 'line' && bl.who) { mc.font = F.who; whoW = mc.measureText(bl.who + ': ').width; }
    bl.lines = wrap(bl.text, F[bl.kind], textW - indent - whoW);
    bl.indent = indent; bl.whoW = whoW;
    const l = bl.kind === 'title' ? fs * 2 : lh;
    bl.y = y; bl.lh = l;
    y += bl.lines.length * l + (bl.kind === 'title' ? fs * 0.2 : bl.kind === 'line' ? fs * 0.15 : fs * 0.55);
  }
  const H = Math.max(previewH + pad * 2, Math.ceil(y + pad));
  const cv = makeCanvas(pad + pw + pad + colW + pad, H), ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
  // the page
  ctx.save(); ctx.translate(pad, pad); ctx.scale(k, k);
  ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 30 / k; ctx.fillStyle = s.pageColor; ctx.fillRect(0, 0, s.pageW, s.pageH); ctx.shadowColor = 'transparent';
  renderPage(ctx, project, page, { planOnly: !art });
  if (numbers) drawPanelNumbers(ctx, page, s.pageW);
  ctx.restore();
  ctx.strokeStyle = '#d8d4e6'; ctx.lineWidth = 2; ctx.strokeRect(pad, pad, pw, previewH);
  // the script
  const x0 = pad + pw + pad;
  ctx.textBaseline = 'top';
  for (const bl of blocks) {
    if (bl.kind === 'panel') {
      const r = fs * 0.95, cy = bl.y + r;
      ctx.fillStyle = '#2a1f5a'; ctx.beginPath(); ctx.arc(x0 + r, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = F.panel; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(bl.text, x0 + r, cy + 1);
      ctx.textAlign = 'left'; ctx.fillStyle = '#2a1f5a';
      ctx.fillText(bl.shot ? `${bl.shot} (${bl.code})` : 'Panel ' + bl.text, x0 + r * 2 + fs * 0.6, cy + 1);
      ctx.strokeStyle = '#e3def3'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, bl.y - fs * 0.5); ctx.lineTo(x0 + textW, bl.y - fs * 0.5); ctx.stroke();
      ctx.textBaseline = 'top';
      continue;
    }
    ctx.fillStyle = bl.kind === 'meta' ? '#6b6585' : bl.kind === 'notes' ? '#3d3757' : '#1b1b1f';
    if (bl.kind === 'notes') { ctx.fillStyle = '#f3f0fb'; ctx.fillRect(x0 - fs * 0.4, bl.y - fs * 0.25, textW + fs * 0.4, bl.lines.length * bl.lh + fs * 0.4); ctx.fillStyle = '#3d3757'; }
    bl.lines.forEach((ln, i) => {
      const yy = bl.y + i * bl.lh;
      let x = x0 + bl.indent;
      if (bl.kind === 'line') {
        if (i === 0) {
          ctx.fillStyle = '#b5338a'; ctx.font = `800 ${fs}px ${font}`; ctx.fillText('›', x0 + fs * 0.4, yy);
          if (bl.who) { ctx.fillStyle = '#1b1b1f'; ctx.font = F.who; ctx.fillText(bl.who + ':', x, yy); }
        }
        x += bl.whoW; ctx.fillStyle = '#1b1b1f';
      }
      ctx.font = F[bl.kind]; ctx.fillText(ln, x, yy);
    });
  }
  return cv;
}
