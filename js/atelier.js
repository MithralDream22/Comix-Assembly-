// AI Atelier as an image source: look images up by project and status, then put them into panels.
//
//  * Desktop app: through the desktop shell, which reads AI Atelier's link.json (port + token).
//  * Android: prepared for a native "AtelierLink" plugin (AI Atelier's content provider on the same
//    device). Until AI Atelier for Android and that plugin exist, the source reports "not available".
//  * Browser: not available (a web page can't read link.json).
// The contract is described in AI Atelier's docs/LINK.md.

import { platform, plugin } from './platform.js';

export const STATUSES = [
  { key: 'none', label: 'Unsorted', color: '#6b7280' },
  { key: 'candidate', label: 'Candidate', color: '#f5a524' },
  { key: 'pre', label: 'Final · pre-upscale', color: '#4f8ef7' },
  { key: 'upscaled', label: 'Final · upscaled', color: '#22c55e' },
  { key: 'rejected', label: 'Rejected', color: '#ef4444' },
];

const desktopImpl = {
  call: (method, route, body) => window.desktop.atelier(method, route, body),
  bytes: (route) => window.desktop.atelierBytes(route),
};
const androidImpl = {
  async call(method, route, body) {
    try { return { running: true, status: 200, ...(await plugin('AtelierLink').request({ method, route, body: body || null })) }; }
    catch (e) { return { running: false, error: String(e?.message || e) }; }
  },
  async bytes(route) {
    try {
      const r = await plugin('AtelierLink').bytes({ route });
      return { running: true, status: 200, type: r.type, data: Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0)) };
    } catch { return { running: false }; }
  },
};
const impl = platform === 'desktop' && window.desktop?.atelier ? desktopImpl
  : platform === 'android' && window.Capacitor?.isPluginAvailable?.('AtelierLink') ? androidImpl : null;

/** Can this build talk to AI Atelier at all? */
export const supported = () => !!impl;

/** {version, projects, statuses, folders} while AI Atelier runs, else null. */
export async function info() {
  if (!impl) return null;
  const r = await impl.call('GET', 'info');
  return r.running && r.status === 200 ? r : null;
}

/** Images matching the filter: {project (uuid|id|'none'|''), status: [...keys], fav, q, offset, limit}. */
export async function images({ project = '', status = [], fav = false, q = '', offset = 0, limit = 120 } = {}) {
  if (!impl) return null;
  const qs = new URLSearchParams();
  if (project) qs.set('project', project);
  if (status.length) qs.set('status', status.join(','));
  if (fav) qs.set('fav', '1');
  if (q.trim()) qs.set('q', q.trim());
  qs.set('offset', offset); qs.set('limit', limit);
  const r = await impl.call('GET', 'images?' + qs.toString().replace(/\+/g, '%20'));
  return r.running && r.status === 200 ? r : null;
}

const thumbs = new Map();
/** Blob URL of an image's thumbnail (cached for the session). */
export function thumbUrl(id) {
  if (!thumbs.has(id)) {
    thumbs.set(id, impl.bytes('thumb/' + id).then((r) => (r?.data ? URL.createObjectURL(new Blob([r.data], { type: r.type || 'image/webp' })) : '')).catch(() => ''));
  }
  return thumbs.get(id);
}

/** The original image file. */
export async function fileBlob(id) {
  const r = await impl.bytes('file/' + id);
  if (!r?.data) throw new Error(r?.running === false ? 'AI Atelier isn’t running' : 'AI Atelier couldn’t read the file');
  return new Blob([r.data], { type: r.type || 'image/png' });
}
