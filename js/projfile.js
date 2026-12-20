// .comix project files: one comic (pages, panels, script, bubbles and all its images) in a single file,
// to move a comic between computers, phones and tablets. It is an ordinary zip:
//   comix.json (what this is) · project.json · images/<file>

import { app } from './app.js';
import { listProjects, saveProject, normalize, putAssetData, assetBlob } from './store.js';
import { zip, saveBlob, safe } from './export.js';
import { h, modal, toast, uid } from './util.js';
import { pickFiles } from './platform.js';

export const EXT = 'comix';

export async function projectFileBlob(p) {
  const enc = new TextEncoder();
  const files = [
    { name: 'comix.json', data: enc.encode(JSON.stringify({ format: 'comix-assembly-project', version: 1, app: 'Comix Assembly', exported: new Date().toISOString() }, null, 1)) },
    { name: 'project.json', data: enc.encode(JSON.stringify(p, null, 1)) },
  ];
  for (const a of Object.values(p.assets)) {
    const b = await assetBlob(p, a.id);
    if (b) files.push({ name: 'images/' + a.file, data: new Uint8Array(await b.arrayBuffer()) });
  }
  return zip(files);
}
export async function shareProjectFile(p) {
  await app.saveNow();
  toast('Packing the comic…', 30000);
  try {
    const blob = await projectFileBlob(p);
    await saveBlob(`${safe(p.name)}.${EXT}`, blob, 'Comix Assembly project', EXT);
  } catch (e) { console.error(e); toast('Could not save the project file: ' + e.message, 6000); }
}

// ------------------------------------------------------------------ reading zips (stored or deflated)

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}
export async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const out = new Map(), dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(off, true) !== 0x02014b50) throw new Error('damaged zip file');
    const method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true);
    const nlen = dv.getUint16(off + 28, true), xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true), local = dv.getUint32(off + 42, true);
    const name = dec.decode(u8.subarray(off + 46, off + 46 + nlen));
    off += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + csize);
    out.set(name, method === 0 ? raw : method === 8 ? await inflate(raw) : null);
  }
  return out;
}

// ------------------------------------------------------------------ importing

/** Read a .comix file and add it to this device's comics. Returns the project or null. */
export async function importProjectFile(file) {
  let entries;
  try { entries = await unzip(await file.arrayBuffer()); } catch (e) { toast('That is not a Comix Assembly project file (' + e.message + ')', 6000); return null; }
  const pj = entries.get('project.json');
  let p;
  try { p = JSON.parse(new TextDecoder().decode(pj)); } catch { p = null; }
  if (!p || p.format !== 'comix-assembly') { toast('That file holds no Comix Assembly comic', 6000); return null; }
  p = normalize(p);
  const existing = (await listProjects()).find((x) => x.id === p.id);
  if (existing) {
    const choice = await modal('This comic is already here', h('p', `“${existing.name}” on this device is the same comic. Replace it with the version in the file (last changed ${new Date(p.updated).toLocaleString()}), or keep both?`),
      [{ label: 'Cancel', value: null }, { label: 'Keep both', value: 'copy' }, { label: 'Replace', primary: true, danger: true, value: 'replace' }]);
    if (!choice) return null;
    if (choice === 'copy') { p.id = uid('pj'); p.name += ' (copy)'; }
  }
  toast('Importing…', 30000);
  await saveProject(p);
  let missing = 0;
  for (const a of Object.values(p.assets)) {
    const data = entries.get('images/' + a.file);
    if (data) await putAssetData(p, a.file, data); else missing++;
  }
  await saveProject(p);
  toast(missing ? `Imported, but ${missing} image${missing > 1 ? 's were' : ' was'} missing from the file` : `Imported “${p.name}”`, 4000);
  return p;
}
export async function pickAndImport() {
  const [f] = await pickFiles({ accept: `.${EXT},.zip,application/zip,application/octet-stream` });
  if (!f) return null;
  return importProjectFile(f);
}
