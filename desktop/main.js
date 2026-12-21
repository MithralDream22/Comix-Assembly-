// Comix Assembly — desktop shell (Electron).
// Serves the app from a private app:// origin and gives it a projects folder on disk:
//   ~/Documents/Comix Assembly/<project>/project.json + images/
// Each project is a plain folder, so it can be backed up, synced or moved like any other files.

const { app, BrowserWindow, protocol, net, shell, ipcMain, dialog, Menu, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const APP_NAME = 'Comix Assembly';
app.setName(APP_NAME);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();

// ------------------------------------------------------------------ prefs + window state

const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
let prefs = {};
function loadPrefs() { try { prefs = JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { prefs = {}; } }
function savePrefs() { try { fs.writeFileSync(prefsFile(), JSON.stringify(prefs, null, 1)); } catch { /* ignore */ } }

const logFile = () => path.join(app.getPath('userData'), 'comix-assembly.log');
function log(...parts) {
  try {
    const f = logFile();
    try { if (fs.statSync(f).size > 1_000_000) fs.renameSync(f, f + '.old'); } catch { /* no log yet */ }
    fs.appendFileSync(f, `[${new Date().toISOString()}] ${parts.join(' ')}\n`);
  } catch { /* ignore */ }
}

// ------------------------------------------------------------------ projects folder

const projectsDir = () => prefs.projectsDir || path.join(app.getPath('documents'), APP_NAME);
const safeName = (n) => String(n || 'Untitled').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/^\.+/, '').trim().slice(0, 120) || 'Untitled';
const safeFile = (n) => path.basename(String(n || '')).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_');

/** id -> folder, rebuilt from disk on every list. */
const folders = new Map();
function scan() {
  const dir = projectsDir();
  fs.mkdirSync(dir, { recursive: true });
  folders.clear();
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const f = path.join(dir, ent.name, 'project.json');
    try {
      const p = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (p?.format !== 'comix-assembly' || !p.id) continue;
      folders.set(p.id, path.join(dir, ent.name));
      out.push(p);
    } catch { /* not a project */ }
  }
  return out;
}
function folderOf(id) {
  if (!folders.has(id)) scan();
  return folders.get(id) || null;
}
function uniqueDir(base) {
  let d = path.join(projectsDir(), base);
  for (let i = 2; fs.existsSync(d); i++) d = path.join(projectsDir(), `${base} (${i})`);
  return d;
}
async function writeAtomic(file, data) {
  const tmp = file + '.tmp';
  await fs.promises.writeFile(tmp, data);
  await fs.promises.rename(tmp, file);
}

ipcMain.handle('projects:list', () => scan());
ipcMain.handle('projects:dir', () => projectsDir());
ipcMain.handle('projects:open-dir', (_e, id) => { const d = id ? folderOf(id) : projectsDir(); fs.mkdirSync(projectsDir(), { recursive: true }); return shell.openPath(d || projectsDir()); });
ipcMain.handle('projects:choose-dir', async () => {
  const res = await dialog.showOpenDialog(win, { title: 'Projects folder', defaultPath: projectsDir(), properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled || !res.filePaths?.[0]) return null;
  prefs.projectsDir = res.filePaths[0]; savePrefs(); folders.clear();
  return prefs.projectsDir;
});
ipcMain.handle('projects:save', async (_e, project) => {
  let dir = folderOf(project.id);
  if (!dir) { dir = uniqueDir(safeName(project.name)); fs.mkdirSync(path.join(dir, 'images'), { recursive: true }); folders.set(project.id, dir); }
  await writeAtomic(path.join(dir, 'project.json'), JSON.stringify(project, null, 1));
  return true;
});
ipcMain.handle('projects:rename-folder', (_e, id, name) => {
  const dir = folderOf(id);
  if (!dir) return false;
  const target = uniqueDir(safeName(name));
  if (path.basename(dir) === safeName(name)) return true;
  try { fs.renameSync(dir, target); folders.set(id, target); return true; } catch (err) { log('rename failed', err.message); return false; }
});
ipcMain.handle('projects:delete', async (_e, id) => {
  const dir = folderOf(id);
  if (!dir) return false;
  // to the desktop's trash, so a slip can be undone
  try { await shell.trashItem(dir); } catch { fs.rmSync(dir, { recursive: true, force: true }); }
  folders.delete(id);
  return true;
});
ipcMain.handle('assets:write', async (_e, id, file, data) => {
  const dir = folderOf(id);
  if (!dir) throw new Error('project folder missing');
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true });
  await writeAtomic(path.join(dir, 'images', safeFile(file)), Buffer.from(data));
  return true;
});
ipcMain.handle('assets:read', async (_e, id, file) => {
  const dir = folderOf(id);
  if (!dir) return null;
  try { return await fs.promises.readFile(path.join(dir, 'images', safeFile(file))); } catch { return null; }
});
ipcMain.handle('assets:delete', async (_e, id, file) => {
  const dir = folderOf(id);
  if (!dir) return false;
  try { await fs.promises.unlink(path.join(dir, 'images', safeFile(file))); } catch { /* gone already */ }
  return true;
});

// ------------------------------------------------------------------ dialogs

ipcMain.handle('dialog:open-images', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Add images', defaultPath: prefs.lastImageDir || app.getPath('pictures'),
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'] }],
  });
  if (res.canceled || !res.filePaths?.length) return [];
  prefs.lastImageDir = path.dirname(res.filePaths[0]); savePrefs();
  return Promise.all(res.filePaths.map(async (f) => ({ name: path.basename(f), data: await fs.promises.readFile(f) })));
});
ipcMain.handle('dialog:save-file', async (_e, { name, data, filters }) => {
  const res = await dialog.showSaveDialog(win, { defaultPath: path.join(prefs.lastExportDir || app.getPath('pictures'), safeFile(name)), filters });
  if (res.canceled || !res.filePath) return null;
  prefs.lastExportDir = path.dirname(res.filePath); savePrefs();
  await fs.promises.writeFile(res.filePath, Buffer.from(data));
  return res.filePath;
});
ipcMain.handle('dialog:choose-folder', async (_e, title) => {
  const res = await dialog.showOpenDialog(win, { title, defaultPath: prefs.lastExportDir || app.getPath('pictures'), properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled || !res.filePaths?.[0]) return null;
  prefs.lastExportDir = res.filePaths[0]; savePrefs();
  return res.filePaths[0];
});
ipcMain.handle('fs:write-into', async (_e, dir, name, data) => {
  const target = path.join(dir, safeFile(name));
  await fs.promises.writeFile(target, Buffer.from(data));
  return target;
});
// middle-click paste guard: empty the primary selection before a middle click can paste it
ipcMain.on('clipboard:clear-selection', (e) => { try { clipboard.clear('selection'); } catch { /* not on this platform */ } e.returnValue = true; });
// ------------------------------------------------------------------ AI Atelier link
// AI Atelier (the image library) writes link.json into its data folder while it runs: port + token.
// Comix Assembly looks images up there by project and status (see AI Atelier's docs/LINK.md).
function atelierDataDir() {
  if (process.env.ATELIER_DATA) return process.env.ATELIER_DATA;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || app.getPath('appData'), 'AI Atelier');
  if (process.platform === 'darwin') return path.join(app.getPath('home'), 'Library', 'Application Support', 'AI Atelier');
  return path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local', 'share'), 'ai-atelier');
}
function atelierLink() {
  try { const l = JSON.parse(fs.readFileSync(path.join(atelierDataDir(), 'link.json'), 'utf8')); return l?.port && l?.token ? l : null; } catch { return null; }
}
/** GET/POST /api/link/<route>. binary=true returns the raw bytes (thumbnails, files). */
function atelierRequest(method, route, body, binary = false) {
  const l = atelierLink();
  if (!l) return Promise.resolve({ running: false });
  return new Promise((resolve) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = require('node:http').request({
      host: '127.0.0.1', port: l.port, path: '/api/link/' + route, method, timeout: binary ? 30000 : 5000,
      headers: { 'X-Atelier-Token': l.token, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) },
    }, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (binary) return resolve(res.statusCode === 200 ? { running: true, status: 200, type: res.headers['content-type'] || '', data: new Uint8Array(buf) } : { running: true, status: res.statusCode });
        try { resolve({ running: true, status: res.statusCode, ...JSON.parse(buf.toString('utf8')) }); } catch { resolve({ running: true, status: res.statusCode, error: 'bad answer' }); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ running: false, error: e.message }));
    if (data) req.write(data);
    req.end();
  });
}
const okRoute = (r) => /^[a-z/0-9?=&.,%_-]+$/i.test(r || '');
ipcMain.handle('atelier', (_e, method, route, body) => (okRoute(route) ? atelierRequest(method, route, body) : { running: false, error: 'bad route' }));
ipcMain.handle('atelier:bytes', (_e, route) => (okRoute(route) ? atelierRequest('GET', route, null, true) : { running: false }));

ipcMain.handle('shell:show', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('log', (_e, msg) => log('app:', String(msg).slice(0, 2000)));

// ------------------------------------------------------------------ window

let win = null;
function createWindow() {
  const st = prefs.window || { width: 1500, height: 940 };
  win = new BrowserWindow({
    x: st.x, y: st.y, width: st.width || 1500, height: st.height || 940, minWidth: 900, minHeight: 560,
    title: APP_NAME, icon: path.join(ROOT, 'icons', 'icon-512.png'),
    backgroundColor: '#1B2A5E', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: true },
  });
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  // let the page write any unsaved edits before the window goes away
  let flushed = false;
  win.on('close', (e) => {
    try { prefs.window = { ...win.getNormalBounds(), maximized: win.isMaximized() }; savePrefs(); } catch { /* ignore */ }
    if (flushed) return;
    e.preventDefault();
    const done = () => { if (flushed) return; flushed = true; if (!win.isDestroyed()) win.close(); };
    ipcMain.once('app:flushed', done);
    setTimeout(done, 4000);
    win.webContents.send('app:flush');
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.on('console-message', (e, ...old) => {
    const level = e.level ?? old[0], msg = e.message ?? old[1];
    if (level === 'error' || level === 'warning' || level === 3 || level === 2) log('renderer', level, msg);
  });
  win.webContents.on('render-process-gone', (_e, d) => {
    log('RENDERER GONE:', d.reason, d.exitCode);
    if (d.reason !== 'clean-exit') setTimeout(() => { if (!win.isDestroyed()) win.webContents.reload(); }, 300);
  });
  log('start', app.getVersion(), process.versions.electron);
  win.loadURL('app://comix/index.html');
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ label: 'Open projects folder', click: () => { fs.mkdirSync(projectsDir(), { recursive: true }); shell.openPath(projectsDir()); } }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [{ label: 'Project page', click: () => shell.openExternal('https://github.com/MithralDream22/Comix-Assembly-') }, { label: 'Show log file', click: () => shell.showItemInFolder(logFile()) }] },
  ]));
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  loadPrefs();
  protocol.handle('app', (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  buildMenu();
  createWindow();
});

app.on('window-all-closed', () => app.quit());
