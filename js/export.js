// Export: single pages (PNG / JPG / WebP), a folder of pages, a CBZ comic archive or a PDF.

import { renderToCanvas } from './render.js';
import { loadImage, isDesktop } from './store.js';
import { h, modal, seg, select, toast, canvasBlob } from './util.js';
import { lsGet, lsSet } from './util.js';
import { pageMarkdown, comicMarkdown, scriptSheet } from './script.js';
import { isNative, shareFile } from './platform.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** Wait until every image a page uses is decoded, so the export is complete. */
export async function pageReady(project, page) {
  const ids = new Set();
  for (const pn of page.panels) for (const im of pn.imgs) ids.add(im.asset);
  await Promise.all([...ids].map((id) => loadImage(project, id)));
  try { await document.fonts.ready; } catch { /* ignore */ }
}
export async function pageBytes(project, page, fmt, scale, quality = 0.92) {
  await pageReady(project, page);
  const cv = renderToCanvas(project, page, scale);
  if (fmt === 'jpg') { const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height; const x = c2.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c2.width, c2.height); x.drawImage(cv, 0, 0); return new Uint8Array(await (await canvasBlob(c2, MIME.jpg, quality)).arrayBuffer()); }
  return new Uint8Array(await (await canvasBlob(cv, MIME[fmt], quality)).arrayBuffer());
}

// ------------------------------------------------------------------ zip (stored, no compression: images are compressed already)

const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = f.data, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), name);
    off += 30 + name.length + data.length;
  }
  const cSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

// ------------------------------------------------------------------ PDF (one JPEG per page, page size = image size at 72 dpi … scaled to 150 dpi)

export function pdf(pages) {
  // pages: [{jpg: Uint8Array, w, h}] in pixels
  const enc = new TextEncoder(), chunks = [], offs = [];
  let len = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length, kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`));
  pages.forEach((pg, i) => {
    const pn = 3 + i * 3, img = pn + 1, cont = pn + 2;
    const W = (pg.w * 72) / 150, H = (pg.h * 72) / 150; // 150 dpi page size
    obj(pn, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /XObject << /I${i} ${img} 0 R >> >> /Contents ${cont} 0 R >>`));
    obj(img, () => { put(`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpg.length} >>\nstream\n`); put(pg.jpg); put('\nendstream'); });
    const cs = `q ${W.toFixed(2)} 0 0 ${H.toFixed(2)} 0 0 cm /I${i} Do Q`;
    obj(cont, () => put(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
  });
  const xref = len, total = 3 + n * 3;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  put(x + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks, { type: 'application/pdf' });
}

// ------------------------------------------------------------------ saving

export const safe = (s) => String(s || 'comic').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim() || 'comic';
export async function saveBlob(name, blob, filterName, ext) {
  if (isNative) return shareFile(name, blob);
  if (isDesktop) {
    const p = await window.desktop.saveFile(name, new Uint8Array(await blob.arrayBuffer()), [{ name: filterName, extensions: [ext] }]);
    if (p) toast('Saved ' + p.split(/[\\/]/).pop());
    return p;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return name;
}
function comicInfo(project, count) {
  const x = (s) => String(s || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);
  return `<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n  <Title>${x(project.name)}</Title>\n  <Summary>${x(project.description)}</Summary>\n  <PageCount>${count}</PageCount>\n  <Manga>${project.settings.rtl ? 'YesAndRightToLeft' : 'No'}</Manga>\n  <Notes>Made with Comix Assembly</Notes>\n</ComicInfo>\n`;
}

/** The export dialog. current: the page open in the editor (or null). */
export async function exportDialog(project, current = null) {
  const prefs = Object.assign({ what: current ? 'current' : 'all', fmt: 'png', scale: 1, quality: 0.92 }, lsGet('comix.export.v1', {}));
  if (!current && prefs.what === 'current') prefs.what = 'all';
  const multi = () => prefs.what !== 'current';
  const fmtSeg = () => h('div.col', { style: { gap: '6px' } },
    seg([['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ...(multi() ? [['cbz', 'CBZ'], ['pdf', 'PDF']] : [])], prefs.fmt, (v) => { prefs.fmt = v; fmtBox.replaceChildren(fmtSeg()); }),
    h('div.row.wrap', h('span.small.muted', 'Planning:'), seg([['md', 'Script (.md)'], ['sheet', 'Page + script image']], prefs.fmt, (v) => { prefs.fmt = v; fmtBox.replaceChildren(fmtSeg()); })));
  const fmtBox = h('div', fmtSeg());
  const body = [
    h('div.label', 'Pages'),
    seg([...(current ? [['current', 'This page']] : []), ['all', `All ${project.pages.length} pages`], ['done', 'Pages marked done']], prefs.what, (v) => { prefs.what = v; if (!multi() && ['cbz', 'pdf'].includes(prefs.fmt)) prefs.fmt = 'png'; fmtBox.replaceChildren(fmtSeg()); }),
    h('div.label', 'Format'), fmtBox,
    h('p.small.muted', 'PNG/JPG/WebP of several pages go into a folder you pick, numbered in reading order. CBZ is a comic archive most comic readers open; PDF uses JPEG pages. Script (.md) puts the panel descriptions, shots and dialogue of the chosen pages into one Markdown file; Page + script image saves each page’s preview with numbered panels next to its script.'),
    h('div.label', 'Size'),
    select([[0.5, '50%'], [1, `100% (${project.settings.pageW} × ${project.settings.pageH})`], [1.5, '150%'], [2, '200%']].map(([v, l]) => [String(v), l]), String(prefs.scale), (v) => { prefs.scale = Number(v); }),
  ];
  const ok = await modal('Export', body, [{ label: 'Cancel', value: false }, { label: 'Export', primary: true, value: true }]);
  if (!ok) return;
  lsSet('comix.export.v1', prefs);
  const pages = prefs.what === 'current' ? [current] : prefs.what === 'done' ? project.pages.filter((p) => p.status === 'done') : project.pages;
  if (!pages.length) { toast('No pages to export'); return; }
  const name = safe(project.name);
  const num = (i) => String(i + 1).padStart(3, '0');
  toast('Exporting…', 60000);
  try {
    if (prefs.fmt === 'md') {
      const text = pages.length === 1 ? pageMarkdown(project, pages[0]) : comicMarkdown(project, pages);
      await saveText(pages.length === 1 ? `${name} - page ${project.pages.indexOf(pages[0]) + 1}.md` : `${name} - script.md`, text);
    } else if (prefs.fmt === 'sheet') {
      const sheet = async (pg) => { await pageReady(project, pg); return new Uint8Array(await (await canvasBlob(scriptSheet(project, pg, { previewH: Math.round(1800 * prefs.scale) }), 'image/png')).arrayBuffer()); };
      if (pages.length === 1) await saveBlob(`${name} ${num(project.pages.indexOf(pages[0]))} - page and script.png`, new Blob([await sheet(pages[0])], { type: 'image/png' }), 'Image', 'png');
      else if (isDesktop) {
        const dir = await window.desktop.chooseFolder('Export page + script images into…');
        if (!dir) { toast('Export cancelled'); return; }
        let last = null;
        for (let i = 0; i < pages.length; i++) last = await window.desktop.writeInto(dir, `${name} ${num(project.pages.indexOf(pages[i]))} - page and script.png`, await sheet(pages[i]));
        toast(`Exported ${pages.length} sheets`);
        if (last) window.desktop.showItem(last);
      } else {
        const files = [];
        for (const pg of pages) files.push({ name: `${name} ${num(project.pages.indexOf(pg))} - page and script.png`, data: await sheet(pg) });
        await saveBlob(name + ' page and script sheets.zip', zip(files), 'Zip', 'zip');
      }
    } else if (prefs.fmt === 'cbz') {
      const files = [];
      for (let i = 0; i < pages.length; i++) files.push({ name: `${num(i)}.png`, data: await pageBytes(project, pages[i], 'png', prefs.scale) });
      files.push({ name: 'ComicInfo.xml', data: new TextEncoder().encode(comicInfo(project, pages.length)) });
      await saveBlob(name + '.cbz', zip(files), 'Comic archive', 'cbz');
    } else if (prefs.fmt === 'pdf') {
      const list = [];
      for (const pg of pages) {
        const jpg = await pageBytes(project, pg, 'jpg', prefs.scale, prefs.quality);
        list.push({ jpg, w: Math.round(project.settings.pageW * prefs.scale), h: Math.round(project.settings.pageH * prefs.scale) });
      }
      await saveBlob(name + '.pdf', pdf(list), 'PDF', 'pdf');
    } else if (pages.length === 1) {
      const pg = pages[0], i = project.pages.indexOf(pg);
      const data = await pageBytes(project, pg, prefs.fmt, prefs.scale, prefs.quality);
      await saveBlob(`${name} ${num(i)} - ${safe(pg.name)}.${prefs.fmt}`, new Blob([data], { type: MIME[prefs.fmt] }), 'Image', prefs.fmt);
    } else if (isDesktop) {
      const dir = await window.desktop.chooseFolder('Export pages into…');
      if (!dir) { toast('Export cancelled'); return; }
      let last = null;
      for (let i = 0; i < pages.length; i++) last = await window.desktop.writeInto(dir, `${name} ${num(i)}.${prefs.fmt}`, await pageBytes(project, pages[i], prefs.fmt, prefs.scale, prefs.quality));
      toast(`Exported ${pages.length} pages`);
      if (last) window.desktop.showItem(last);
    } else {
      const files = [];
      for (let i = 0; i < pages.length; i++) files.push({ name: `${name} ${num(i)}.${prefs.fmt}`, data: await pageBytes(project, pages[i], prefs.fmt, prefs.scale, prefs.quality) });
      await saveBlob(name + ' pages.zip', zip(files), 'Zip', 'zip');
    }
  } catch (e) { console.error(e); toast('Export failed: ' + e.message, 6000); }
}

// ------------------------------------------------------------------ quick saves used by the planner

export async function saveText(fileName, text) {
  return saveBlob(safe(fileName.replace(/\.md$/i, '')) + '.md', new Blob([text], { type: 'text/markdown' }), 'Markdown', 'md');
}
export async function saveSheet(project, page) {
  toast('Rendering…', 20000);
  await pageReady(project, page);
  const cv = scriptSheet(project, page);
  const n = String(project.pages.indexOf(page) + 1).padStart(3, '0');
  await saveBlob(`${safe(project.name)} ${n} - page and script.png`, await canvasBlob(cv, 'image/png'), 'Image', 'png');
  if (!isDesktop) toast('Saved');
}
