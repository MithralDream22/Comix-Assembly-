// Notes for a comic, in Markdown, with images.
//
//  * "This comic": notes stored in the comic itself (they travel with .comix project files).
//    Their images point at the comic's own library: comix:<asset id>.
//  * "AI Atelier · <project>": the notes of the comic's linked AI Atelier project (the project chosen
//    in its Atelier filter). They live in AI Atelier and are read and written live, so both apps show
//    the same notes. Their images use AI Atelier's own form: image:<id>.

import { h, toast, confirm, select as selectEl, lsGet, lsSet, uid } from './util.js';
import { app } from './app.js';
import * as atelier from './atelier.js';
import { platform } from './platform.js';
import { renderMarkdown, toggleTask } from './markdown.js';
import { openImagePicker, importAtelier, assetUrl, atelierFilter } from './picker.js';

const now = () => Date.now() / 1000;
const MODES = [['edit', 'Write'], ['split', 'Split'], ['read', 'Read']];

export function notesView(project, focusId = null) {
  project.notes ||= [];
  const el = h('div.view.notes-view');
  let q = '', mode = lsGet('comix.notesMode', 'split');
  let cur = null;           // {src: 'comic'|'atelier', note}
  let at = { state: 'off', notes: [], name: '' }; // state: off | unlinked | old | ok
  let pending = null, saveT = 0, sig = null, pollT = 0, alive = true, conflicted = false;

  const linked = () => { const p = atelierFilter(project).project; return p && p !== 'none' ? p : ''; };
  const listEl = h('div.n-items'), edEl = h('div.n-ed');
  const search = h('input.input', { type: 'search', placeholder: 'Search notes…', on: { input: (e) => { q = e.target.value.toLowerCase(); drawList(); } } });
  el.append(h('div.n-wrap',
    h('aside.n-list', h('div.n-list-top', h('button.btn.primary.small', { on: { click: () => newNote('comic') } }, '＋ Note'), search), listEl),
    edEl));

  // ------------------------------------------------------------------ AI Atelier side
  async function loadAtelier() {
    if (!atelier.supported()) { at = { state: 'unsupported', notes: [] }; return; }
    const info = await atelier.info();
    if (!info) { at = { state: 'off', notes: [] }; return; }
    if (info.notes_sig === undefined) { at = { state: 'old', notes: [] }; return; }
    sig = JSON.stringify(info.notes_sig);
    const uuid = linked();
    if (!uuid) { at = { state: 'unlinked', notes: [], projects: info.projects.filter((p) => !p.archived) }; return; }
    const proj = info.projects.find((p) => p.uuid === uuid);
    if (!proj) { at = { state: 'unlinked', gone: true, notes: [], projects: info.projects.filter((p) => !p.archived) }; return; }
    const r = await atelier.notesList(uuid);
    at = { state: r.ok ? 'ok' : 'off', notes: r.notes || [], name: proj?.name || 'linked project', uuid };
  }
  async function poll() {
    if (!alive) return;
    pollT = setTimeout(poll, 4000);
    if (document.hidden || at.state !== 'ok') return;
    const s = await atelier.notesSig();
    if (s == null || s === sig) return;
    sig = s;
    await loadAtelier(); drawList();
    if (cur?.src === 'atelier' && !pending && !conflicted) {
      const id = cur.note.id, r = await atelier.noteGet(id);
      if (cur?.note.id !== id || pending || conflicted) return;
      if (r.status === 404) { toast('This note was deleted in AI Atelier'); cur = null; drawEditor(); return; }
      if (r.ok && r.updated !== cur.note.updated) takeRemote(r);
    }
  }

  // ------------------------------------------------------------------ list
  const match = (n) => !q || (n.title || '').toLowerCase().includes(q) || (n.body ?? n.excerpt ?? '').toLowerCase().includes(q);
  const order = (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updated || 0) - (a.updated || 0);
  function item(src, n) {
    const on = cur && cur.src === src && cur.note.id === n.id;
    const text = (n.body ?? n.excerpt ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, '🖼').replace(/\[[xX]\]/g, '☑').replace(/\[ \]/g, '☐').replace(/[#*_>`~-]/g, '').trim().slice(0, 90);
    return h('div.n-item' + (on ? '.on' : ''), { on: { click: () => open(src, n.id) } },
      h('div.t', n.pinned ? h('span', { title: 'Pinned' }, '📌 ') : null, n.title || 'Untitled note'),
      h('div.x.small.muted', text || '…'));
  }
  function drawList() {
    const mine = project.notes.filter(match).sort(order);
    const rows = [h('div.label.n-group', 'This comic'), ...mine.map((n) => item('comic', n))];
    if (!mine.length) rows.push(h('div.small.muted.n-hint', q ? 'No matches.' : 'Notes kept with this comic.'));
    rows.push(h('div.label.n-group', h('span.grow', at.state === 'ok' ? `AI Atelier · ${at.name}` : 'AI Atelier'),
      at.state === 'ok' ? h('button.icon-btn.sm', { title: 'New note in AI Atelier', 'aria-label': 'New shared note', on: { click: () => newNote('atelier') } }, '＋') : null));
    if (at.state === 'ok') {
      const shared = at.notes.filter(match).sort(order);
      rows.push(...shared.map((n) => item('atelier', n)));
      if (!shared.length) rows.push(h('div.small.muted.n-hint', q ? 'No matches.' : 'This project has no notes yet. Notes made here show up in AI Atelier too.'));
    } else if (at.state === 'unlinked') {
      rows.push(h('div.small.muted.n-hint', at.gone ? 'This comic’s AI Atelier project no longer exists. Link it to another one to share notes:' : 'Link this comic to an AI Atelier project to share its notes:'),
        selectEl([['', 'Choose a project…'], ...at.projects.map((p) => [p.uuid, p.name])], '', async (v) => {
          if (!v) return;
          project.settings.atelier = { ...atelierFilter(project), project: v }; app.save();
          await loadAtelier(); drawList();
        }, 'The AI Atelier project whose notes this comic shares'));
    } else {
      rows.push(h('div.small.muted.n-hint', {
        off: platform === 'android' ? 'AI Atelier isn’t available. Install AI Atelier for Android (1.6 or newer) to share notes.' : 'AI Atelier isn’t running. Start it to see and edit the linked project’s notes.',
        old: 'Shared notes need AI Atelier 1.5 or newer.',
        unsupported: 'Shared notes work in the desktop and Android apps, with AI Atelier on the same device.',
      }[at.state] || ''), at.state === 'off' ? h('button.btn.small', { on: { click: async () => { await loadAtelier(); drawList(); } } }, '↻ Try again') : null);
    }
    listEl.replaceChildren(...rows);
  }

  // ------------------------------------------------------------------ open / create / delete
  async function open(src, id) {
    if (conflicted) { conflicted = false; pending = null; }
    await flush();
    if (src === 'comic') { const n = project.notes.find((x) => x.id === id); cur = n ? { src, note: n } : null; }
    else {
      const r = await atelier.noteGet(id);
      if (!r.ok) { toast(r.status === 404 ? 'This note was deleted in AI Atelier' : 'AI Atelier didn’t answer'); await loadAtelier(); drawList(); return; }
      cur = { src, note: r };
    }
    drawList(); drawEditor();
  }
  async function newNote(src) {
    await flush();
    if (src === 'comic') {
      const n = { id: uid('nt'), title: '', body: '', pinned: false, created: now(), updated: now() };
      project.notes.push(n); app.save(); cur = { src, note: n };
    } else {
      const r = await atelier.noteCreate(at.uuid, '', '');
      if (!r.ok) { toast('AI Atelier couldn’t create the note'); return; }
      cur = { src, note: r }; await loadAtelier();
    }
    drawList(); drawEditor();
    edEl.querySelector('.n-title')?.focus();
  }
  async function remove() {
    if (!cur || !(await confirm('Delete note?', `“${cur.note.title || 'Untitled note'}” will be deleted${cur.src === 'atelier' ? ' from AI Atelier too' : ''}.`))) return;
    clearTimeout(saveT); pending = null;
    if (cur.src === 'comic') { project.notes = project.notes.filter((n) => n !== cur.note); app.save(); }
    else { await atelier.noteDelete(cur.note.id); await loadAtelier(); }
    cur = null; drawList(); drawEditor();
  }

  // ------------------------------------------------------------------ saving
  function changed(fields) {
    Object.assign(cur.note, fields);
    if (cur.src === 'comic') { cur.note.updated = now(); app.save(); drawListSoon(); return; }
    pending = { ...(pending || {}), ...fields, id: cur.note.id };
    if (conflicted) return; // waits for Keep mine / Use theirs
    setSaved('Saving…');
    clearTimeout(saveT); saveT = setTimeout(flush, 800);
  }
  let listT = 0;
  const drawListSoon = () => { clearTimeout(listT); listT = setTimeout(drawList, 400); };
  async function flush(force = false) {
    clearTimeout(saveT);
    if (!pending || cur?.src !== 'atelier') { pending = null; return; }
    const { id, ...fields } = pending; pending = null;
    const r = await atelier.noteUpdate(id, fields, cur.note.updated, force);
    if (r.ok) {
      if (cur?.note.id === id) cur.note.updated = r.updated;
      setSaved('Saved in AI Atelier'); sig = null; return;
    }
    if (r.status === 409 && r.note) { conflict(fields, r.note); return; }
    if (r.status === 404) { toast('This note was deleted in AI Atelier'); cur = null; await loadAtelier(); drawList(); drawEditor(); return; }
    pending = { ...fields, id }; setSaved('Not saved — AI Atelier isn’t answering'); saveT = setTimeout(flush, 5000);
  }
  /** Show a newer version from AI Atelier without losing the place in the text. */
  function takeRemote(r) {
    cur.note = r;
    const t = edEl.querySelector('.n-title');
    if (!t || !ta) { drawEditor(); return; }
    if (t.value !== (r.title || '')) t.value = r.title || '';
    if (ta.value !== (r.body || '')) { const a = ta.selectionStart, b = ta.selectionEnd; ta.value = r.body || ''; ta.setSelectionRange(Math.min(a, ta.value.length), Math.min(b, ta.value.length)); }
    preview(); setSaved('Updated from AI Atelier'); drawListSoon();
  }
  function conflict(mine, theirs) {
    const slot = edEl.querySelector('.n-conflict');
    if (!slot) return;
    setSaved('Not saved');
    conflicted = { mine, theirs };
    slot.replaceChildren(h('div.conflict', '⚠ This note was changed in AI Atelier while you were editing it here.',
      h('button.btn.small', { on: { click: () => { conflicted = false; pending = { ...mine, ...(pending || {}), id: cur.note.id }; slot.replaceChildren(); flush(true); } } }, 'Keep mine'),
      h('button.btn.small', { on: { click: () => { conflicted = false; pending = null; clearTimeout(saveT); slot.replaceChildren(); takeRemote(theirs); } } }, 'Use theirs')));
  }
  const setSaved = (t) => { const s = edEl.querySelector('.n-saved'); if (s) s.textContent = t; };

  // ------------------------------------------------------------------ editor
  let ta = null, pv = null;
  function drawEditor() {
    if (!cur) {
      edEl.replaceChildren(h('div.empty', h('div', 'Pick a note, or start one.'),
        h('div.row', { style: { justifyContent: 'center', marginTop: '10px' } }, h('button.btn.primary', { on: { click: () => newNote('comic') } }, '＋ Note in this comic'),
          at.state === 'ok' ? h('button.btn', { on: { click: () => newNote('atelier') } }, '＋ Shared note in AI Atelier') : null)));
      return;
    }
    const n = cur.note;
    const title = h('input.input.n-title', { value: n.title || '', placeholder: 'Untitled note', on: { input: (e) => changed({ title: e.target.value }) } });
    ta = h('textarea.input.n-src', { value: n.body || '', spellcheck: true, placeholder: '# Heading, **bold**, - [ ] task, ![image](…) — or 🖼 to add images',
      on: { input: (e) => { changed({ body: e.target.value }); previewSoon(); }, keydown: keys } });
    pv = h('div.n-preview.md');
    pv.addEventListener('click', (e) => {
      const box = e.target.closest('input[data-task]');
      if (box) { const v = toggleTask(ta.value, +box.dataset.task); ta.value = v; changed({ body: v }); }
    });
    const tb = (label, title, fn) => h('button.tb', { title, 'aria-label': title, on: { click: (e) => { e.preventDefault(); fn(); ta.focus(); } } }, label);
    const modes = h('div.seg', MODES.map(([m, l]) => h('button' + (mode === m ? '.on' : ''), { on: { click: () => { mode = m; lsSet('comix.notesMode', m); body.className = 'n-body ' + m; modes.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', MODES[i][0] === m)); preview(); } } }, l)));
    const body = h('div.n-body.' + mode, ta, pv);
    edEl.replaceChildren(
      h('div.n-head', title,
        h('span.n-where.small', cur.src === 'atelier' ? `Shared · AI Atelier · ${at.name}` : 'This comic'),
        h('span.n-saved.small.muted'),
        h('button.icon-btn.sm' + (n.pinned ? '.on' : ''), { title: 'Pin to the top', 'aria-label': 'Pin', on: { click: (e) => { changed({ pinned: !n.pinned }); e.currentTarget.classList.toggle('on', n.pinned); drawListSoon(); } } }, '📌'),
        h('button.icon-btn.sm', { title: 'Delete note', 'aria-label': 'Delete note', on: { click: remove } }, '🗑')),
      h('div.n-tools',
        tb(h('b', 'B'), 'Bold (Ctrl B)', () => wrap('**')), tb(h('i', 'I'), 'Italic (Ctrl I)', () => wrap('*')), tb('H', 'Heading', () => linePrefix('## ')),
        tb('•', 'List', () => linePrefix('- ')), tb('☐', 'Checklist', () => linePrefix('- [ ] ')), tb('❝', 'Quote', () => linePrefix('> ')),
        tb('🔗', 'Link (Ctrl K)', link), h('span.n-sep'),
        h('button.btn.small', { title: 'Add images from AI Atelier or this comic', on: { click: pickImages } }, '🖼 Images'),
        h('span.grow'), modes),
      h('div.n-conflict'),
      body);
    preview();
  }
  let pvT = 0;
  const previewSoon = () => { clearTimeout(pvT); pvT = setTimeout(preview, 250); };
  function preview() {
    if (!pv || mode === 'edit') return;
    pv.innerHTML = renderMarkdown(ta.value) || '<p class="muted">Nothing written yet.</p>';
    for (const img of pv.querySelectorAll('img[data-md-src]')) resolveImg(img);
  }
  function resolveImg(img) {
    const url = img.dataset.mdSrc;
    let m;
    const missing = (why) => { img.replaceWith(h('span.md-missing', { title: why }, '🖼 ' + (img.alt || url))); };
    if ((m = /^comix:(.+)$/.exec(url))) {
      if (!project.assets[m[1]]) return missing('Not in this comic’s images');
      assetUrl(project, m[1]).then((u) => { if (u) img.src = u; else missing('Couldn’t read the image'); });
    } else if ((m = /^image:(\d+)$/.exec(url))) {
      if (!atelier.supported()) return missing('An AI Atelier image');
      atelier.thumbUrl(m[1]).then((u) => { if (u) img.src = u; else missing('AI Atelier isn’t running'); });
    } else if (/^https?:\/\//i.test(url)) img.src = url;
    else missing('Unknown image');
  }

  // text helpers
  function insert(text) {
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.setRangeText(text, s, e, 'end');
    changed({ body: ta.value }); preview();
  }
  function wrap(mark) {
    const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e) || 'text';
    ta.setRangeText(mark + sel + mark, s, e, 'select');
    ta.setSelectionRange(s + mark.length, s + mark.length + sel.length);
    changed({ body: ta.value }); previewSoon();
  }
  function linePrefix(pre) {
    const v = ta.value, s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let e = v.indexOf('\n', ta.selectionEnd); if (e < 0) e = v.length;
    const lines = v.slice(s, e).split('\n').map((l) => (l.startsWith(pre) ? l.slice(pre.length) : pre + l));
    ta.setRangeText(lines.join('\n'), s, e, 'select');
    changed({ body: ta.value }); previewSoon();
  }
  function link() {
    const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e) || 'link';
    ta.setRangeText(`[${sel}](https://)`, s, e, 'end');
    ta.setSelectionRange(s + sel.length + 3, s + sel.length + 11);
    changed({ body: ta.value }); previewSoon();
  }
  function keys(e) {
    if (!(e.ctrlKey || e.metaKey)) {
      // Enter continues a list
      if (e.key === 'Enter' && !e.shiftKey) {
        const v = ta.value, s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1, line = v.slice(s, ta.selectionStart);
        const m = /^(\s*)([-*+]|\d+[.)])(\s+\[[ xX]\])?\s+/.exec(line);
        if (m) {
          e.preventDefault();
          if (line.trim() === m[0].trim()) { ta.setRangeText('', s, ta.selectionStart, 'end'); changed({ body: ta.value }); return; }
          const num = /\d+/.exec(m[2]);
          insert('\n' + m[1] + (num ? `${+num[0] + 1}${m[2].slice(-1)}` : m[2]) + (m[3] ? ' [ ]' : '') + ' ');
        }
      }
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'b') { e.preventDefault(); wrap('**'); } else if (k === 'i') { e.preventDefault(); wrap('*'); } else if (k === 'k') { e.preventDefault(); link(); }
  }

  // images: picked like images for a panel, from AI Atelier or the comic's library
  function pickImages() {
    const shared = cur.src === 'atelier', start = ta.selectionStart, end = ta.selectionEnd;
    openImagePicker(project, {
      title: shared ? 'Images for this shared note' : 'Images for this note',
      multi: true,
      hint: shared ? 'Shared notes can show AI Atelier images.' : 'Images from AI Atelier are copied into this comic.',
      onPickMany: async (picks) => {
        const out = [], skipped = [];
        for (const p of picks) {
          try {
            if (shared) {
              let id = p.kind === 'atelier' ? p.img.id : (p.asset.src?.path ? await atelier.idForPath(p.asset.src.path) : null);
              if (id == null) { skipped.push(p.asset?.name); continue; }
              out.push(`![${alt(p.kind === 'atelier' ? p.img.name : p.asset.name)}](image:${id})`);
            } else {
              const a = p.kind === 'atelier' ? await importAtelier(project, p.img) : p.asset;
              out.push(`![${alt(a.name)}](comix:${a.id})`);
            }
          } catch (e) { toast(e.message); return false; }
        }
        if (skipped.length) toast(`${skipped.length} image${skipped.length > 1 ? 's aren’t' : ' isn’t'} in AI Atelier, so ${skipped.length > 1 ? 'they' : 'it'} can’t go into a shared note`, 4000);
        if (out.length) {
          ta.focus(); ta.setSelectionRange(start, end);
          // an empty list item left by Enter is replaced, not kept as a stray bullet
          const ls = ta.value.lastIndexOf('\n', start - 1) + 1, emptyItem = /^\s*([-*+]|\d+[.)])(\s+\[[ xX]\])?\s*$/.test(ta.value.slice(ls, start));
          const from = emptyItem ? ls : start, before = ta.value.slice(0, from), sep = before && !before.endsWith('\n') ? '\n' : '';
          ta.setSelectionRange(from, end);
          insert(sep + out.join('\n') + '\n');
        }
        return true;
      },
    });
  }
  const alt = (name) => String(name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[[\]]/g, '');

  // ------------------------------------------------------------------ start
  drawList(); drawEditor();
  loadAtelier().then(() => {
    drawList();
    if (focusId) open(focusId.src, focusId.id);
    else if (!cur && project.notes.length) open('comic', [...project.notes].sort(order)[0].id);
    else if (!cur) drawEditor();
  });
  poll();
  return {
    el,
    destroy() { alive = false; clearTimeout(pollT); flush(); },
  };
}

/** How many notes a comic keeps itself (for buttons). */
export const noteCount = (project) => (project.notes || []).length;
