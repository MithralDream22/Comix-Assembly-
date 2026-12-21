// A small, safe API for the app (window.desktop). Without it (web version) projects live in IndexedDB.
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  listProjects: call('projects:list'),
  projectsDir: call('projects:dir'),
  openProjectsDir: call('projects:open-dir'),
  chooseProjectsDir: call('projects:choose-dir'),
  saveProject: call('projects:save'),
  renameProjectFolder: call('projects:rename-folder'),
  deleteProject: call('projects:delete'),
  writeAsset: call('assets:write'),
  readAsset: call('assets:read'),
  deleteAsset: call('assets:delete'),
  openImages: call('dialog:open-images'),
  saveFile: (name, data, filters) => ipcRenderer.invoke('dialog:save-file', { name, data, filters }),
  chooseFolder: call('dialog:choose-folder'),
  writeInto: call('fs:write-into'),
  showItem: call('shell:show'),
  log: call('log'),
  /** AI Atelier link: atelier('GET', 'images?project=…') → {running, …answer}; atelierBytes('thumb/12') → {data}. */
  atelier: (method, route, body) => ipcRenderer.invoke('atelier', method, route, body),
  atelierBytes: (route) => ipcRenderer.invoke('atelier:bytes', route),
  /** Empties the Linux primary selection (synchronously, so it happens before the paste would). */
  clearSelection: () => ipcRenderer.sendSync('clipboard:clear-selection'),
  /** Called before the window closes; the app saves, then calls flushed(). */
  onFlush: (fn) => ipcRenderer.on('app:flush', () => fn()),
  flushed: () => ipcRenderer.send('app:flushed'),
});
