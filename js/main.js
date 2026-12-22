// Comix Assembly — app shell: top bar and the three views (comics → pages → page editor).

import { app } from './app.js';
import { h, toast } from './util.js';
import { applyTheme } from './themes.js';
import { homeView, projectView, appSettings, projectSettings } from './home.js';
import { editorView } from './editor.js';
import { writerView } from './writer.js';
import { notesView } from './notes.js';
import { exportDialog } from './export.js';
import { listProjects } from './store.js';
import { lsGet, lsSet } from './util.js';
import { state } from './state.js';
import { isNative, plugin } from './platform.js';

const root = document.getElementById('app');
const top = h('div.topbar');
const main = h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } });
root.append(top, main);

let current = null; // { el, destroy?, E? }

function crumb(label, onClick, cur = false) { return h('button' + (cur ? '.cur' : ''), { title: label, on: { click: onClick } }, label); }

function refreshTop() {
  const p = app.project;
  const logo = h('div.logo', h('img', { src: 'icons/icon.svg', alt: '' }), app.view === 'home' ? 'Comix Assembly' : null);
  const crumbs = h('div.crumbs');
  if (app.view !== 'home') crumbs.append(crumb('All comics', () => go('home')));
  if (p && app.view !== 'home') crumbs.append(h('span.sep', '›'), crumb(p.name, () => go('project', p), app.view === 'project'));
  if (p && app.view === 'notes') crumbs.append(h('span.sep', '›'), crumb('Notes', () => {}, true));
  const items = [logo, crumbs];
  if ((app.view === 'editor' && current?.E) || (app.view === 'writer' && current?.currentPage)) {
    const E = current.E, pg = E ? E.page : current.currentPage(), i = p.pages.indexOf(pg), mode = E ? E.mode : 'script';
    if (E) crumbs.append(h('span.sep', '›'), h('button.icon-btn.sm', { title: 'Previous page (PgUp)', 'aria-label': 'Previous page', disabled: i <= 0, on: { click: () => stepPage(-1) } }, '‹'),
      crumb(`${i + 1}. ${pg.name}`, () => {}, true),
      h('button.icon-btn.sm', { title: 'Next page (PgDn)', 'aria-label': 'Next page', disabled: i >= p.pages.length - 1, on: { click: () => stepPage(1) } }, '›'));
    else crumbs.append(h('span.sep', '›'), crumb('Script', () => {}, true));
    const to = (m) => () => {
      if (m === mode) return;
      if (m === 'script') return go('writer', p, pg.id);
      if (E) E.setMode(m); else go('editor', p, pg.id, m);
    };
    items.push(h('div.spacer'), h('div.mode-tabs', { role: 'tablist', title: 'Tab switches Plan / Assemble' },
      h('button' + (mode === 'script' ? '.on' : ''), { role: 'tab', on: { click: to('script') } }, 'Script'),
      h('button' + (mode === 'plan' ? '.on' : ''), { role: 'tab', on: { click: to('plan') } }, 'Plan'),
      h('button' + (mode === 'assemble' ? '.on' : ''), { role: 'tab', on: { click: to('assemble') } }, 'Assemble')), h('div.spacer'),
    h('button.btn.small', { title: 'This comic’s notes (shared with its AI Atelier project)', on: { click: () => go('notes', p) } }, '📝 Notes'),
    h('button.btn.small', { title: 'Comic settings: size, margin, gutter, borders', 'aria-label': 'Comic settings', on: { click: () => app.openSettings() } }, '⚙'),
    h('button.btn.small', { title: 'Export (Ctrl E)', on: { click: () => exportDialog(p, pg) } }, '⤓ Export'));
  } else items.push(h('div.spacer'));
  items.push(h('span.small.muted.save-state', { style: { minWidth: '54px', textAlign: 'right' } }, ''), h('button.icon-btn', { title: 'Settings & shortcuts', on: { click: appSettings } }, '☰'));
  top.replaceChildren(...items);
}
app.refreshTop = refreshTop;

function stepPage(d) {
  const p = app.project, E = current?.E;
  if (!E) return;
  const i = p.pages.indexOf(E.page) + d;
  if (i < 0 || i >= p.pages.length) return;
  go('editor', p, p.pages[i].id, E.mode);
}
app.stepPage = stepPage;
app.openSettings = async () => {
  const p = app.project;
  if (!p || !(await projectSettings(p))) return;
  if (current?.E) { current.E.fit(); current.E.redraw(); current.E.refreshSide(); }
  else if (app.view === 'writer') go('writer', p, app.pageId);
};

async function go(view, project = app.project, pageId = null, mode = null) {
  await app.saveNow();
  current?.destroy?.();
  (current?.el?._off || []).forEach((f) => f());
  current = null;
  app.view = view; app.project = view === 'home' ? null : project; app.pageId = pageId;
  lsSet('comix.last', { view, project: project?.id || null, page: pageId });
  if (view === 'home') current = { el: await homeView() };
  else if (view === 'project') current = { el: projectView(project) };
  else if (view === 'writer') current = writerView(project, pageId);
  else if (view === 'notes') current = notesView(project);
  else {
    const pg = project.pages.find((x) => x.id === pageId);
    const m = mode || lsGet('comix.mode', null) || (pg && pg.status !== 'plan' ? 'assemble' : 'plan');
    current = editorView(project, pageId, m);
  }
  main.replaceChildren(current.el);
  refreshTop();
}
app.go = go;

import('./state.js').then(({ events }) => {
  events.on('saved', () => { const s = top.querySelector('.save-state'); if (s) { s.textContent = 'Saved ✓'; clearTimeout(s._t); s._t = setTimeout(() => { s.textContent = ''; }, 1400); } });
});

applyTheme();

// ------------------------------------------------------------------ Android: back button, saving when the app is put away
if (isNative) {
  document.documentElement.classList.add('android');
  const App = plugin('App');
  App?.addListener('backButton', () => {
    if (document.querySelector('.modal-back')) { dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
    if (document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement) { document.activeElement.blur(); return; }
    if (app.view === 'editor' || app.view === 'writer' || app.view === 'notes') go('project', app.project);
    else if (app.view === 'project') go('home');
    else App.exitApp();
  });
  App?.addListener('pause', () => { app.saveNow(); });
}

// ------------------------------------------------------------------ middle-click paste guard (Linux)
// On Linux a middle click pastes the "primary selection" (whatever text was last highlighted) into the
// field under the pointer. With the setting on, a middle click never pastes anything in this app.
{
  let midAt = -1e9;
  const on = () => state.settings.blockMiddlePaste;
  const editable = (t) => t?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  addEventListener('mousedown', (e) => {
    if (e.button !== 1 || !on()) return;
    midAt = performance.now();
    if (editable(e.target)) { e.preventDefault(); try { window.desktop?.clearSelection?.(); } catch { /* ignore */ } }
  }, true);
  for (const ev of ['mouseup', 'auxclick']) addEventListener(ev, (e) => { if (e.button === 1 && on() && editable(e.target)) e.preventDefault(); }, true);
  const recent = () => on() && performance.now() - midAt < 800;
  addEventListener('paste', (e) => { if (recent()) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  addEventListener('beforeinput', (e) => { if (recent() && /^insertFrom(Paste|Drop)/.test(e.inputType)) e.preventDefault(); }, true);
}
(async () => {
  // reopen where the user left off
  const last = lsGet('comix.last', null);
  if (last?.project) {
    const p = (await listProjects()).find((x) => x.id === last.project);
    if (p) { if ((last.view === 'editor' || last.view === 'writer') && p.pages.some((x) => x.id === last.page)) return go(last.view, p, last.page); return go('project', p); }
  }
  go('home');
})().catch((e) => { console.error(e); toast('Something went wrong: ' + e.message, 6000); go('home'); });
window.addEventListener('error', (e) => window.desktop?.log?.(e.message + ' ' + (e.filename || '') + ':' + (e.lineno || '')));
