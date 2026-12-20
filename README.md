# Comix Assembly

Plan and assemble comic pages from your own art. You shape the panels, write down what happens in each one, fill them with images and letter the page with speech bubbles. Made for digital comics, as a Linux desktop app.

## Mission

Comix Assembly is free and open-source software, built on the work of others. This is how we see that.

### Not theft

Everything changed or written here goes back to the public under FOSS licenses, the same way it reached us. Comix Assembly is published under the most permissive license its components allow.

### Not plagiarism

Credit belongs to the people whose work this stands on. Every project Comix Assembly builds on is listed below with its authors, its license and, where one exists, a way to support it. We take no glory for ourselves.

### Why bother

FOSS has had an ergonomics problem for decades: the code underneath is solid, but the interfaces on top often don't respect the user's time or intelligence. Gardiner Bryant puts it well in [Hammers Without Handles](https://gardinerbryant.com/hammers-without-handles-linux-ux-sucks/). Free software can compete with the best proprietary apps once its interfaces are designed with purpose, instead of resembling the controls of a German WW1 nuclear submarine. Comix Assembly is that attempt for putting comic pages together.

### Credits

| Project | Author(s) | License | Support / donate |
|---|---|---|---|
| Speech Bubble plug-in for GIMP — cloud bumps spread evenly by arc length, tapered tail spines, a movable tail start point, bubble size with a minimum padding, automatic line widths aiming for a pleasant bubble shape | MithralDream22 | unpublished; reused by its author | — |
| [NAI Dreamweaver Studio](https://github.com/MithralDream22/NAI-Dreamweaver-Studio) — speech-bubble shapes (oval, box, cloud, burst, whisper), the Electron desktop shell and AppImage workflow, the look of the controls | MithralDream22 | GPL-3.0 (the parts reused here are relicensed as MIT by their author) | — |
| [TrueScribe](https://github.com/MithralDream22/TrueScribe) — the themes (gradients and star backdrop) | MithralDream22 | MIT | — |
| [Electron](https://www.electronjs.org) and [electron-builder](https://www.electron.build) — the Linux desktop app | OpenJS Foundation and contributors; electron-builder contributors | MIT | [OpenJS Foundation](https://openjsf.org) |
| [Comic Neue](https://github.com/crozynski/comicneue) — default lettering font (bundled) | Craig Rozynski and the Comic Neue Project Authors | SIL OFL 1.1 | [comicneue.com](https://comicneue.com) |
| [Bangers](https://fonts.google.com/specimen/Bangers) — shouts and sound effects (bundled) | Vernon Adams | SIL OFL 1.1 | — |
| [Patrick Hand](https://fonts.google.com/specimen/Patrick+Hand) — hand-lettered style (bundled) | Patrick Wagesreiter | SIL OFL 1.1 | — |
| [Kalam](https://fonts.google.com/specimen/Kalam) — handwritten style (bundled) | Indian Type Foundry | SIL OFL 1.1 | [indiantypefoundry.com](https://www.indiantypefoundry.com) |
| [Fontsource](https://fontsource.org) — packaging of the fonts above | Fontsource contributors | MIT | [Open Collective](https://opencollective.com/fontsource) |

Comix Assembly's own source code is MIT. The fonts keep their SIL Open Font License (`LICENSES/`).

---

## Running it

### Linux desktop app (AppImage)

1. Download `Comix-Assembly-<version>-x86_64.AppImage` from the [Releases](https://github.com/MithralDream22/Comix-Assembly/releases) page.
2. Make it executable (`chmod +x Comix-Assembly-*.AppImage`, or *Properties → Allow executing as program*) and run it.
3. Optional: [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) or AppImageLauncher adds it to your application menu.

**If it does not start:**
- *"AppImages require FUSE"* (Ubuntu 22.04 and newer): install `libfuse2` (`libfuse2t64` on 24.04), or run it with `--appimage-extract-and-run`.
- *Sandbox / namespace error* (Ubuntu 24.04's AppArmor): run it with `--no-sandbox`, or allow the app in AppArmor.

Build it yourself with Node.js 22: `npm ci && npm run dist` (the AppImage lands in `dist/`). `npm start` runs it without packaging. Pushing a tag such as `v0.1.1` makes GitHub Actions build the AppImage and attach it to a release.

### Web version

It is also a static web page with no build step: run any static server in this folder (`python3 -m http.server 8000`) and open <http://localhost:8000>. In the browser, projects live in the browser's storage instead of folders.

## Where your comics are stored

Each comic is a folder in `~/Documents/Comix Assembly/` (*📂 Projects folder* on the home screen):

```
Comix Assembly/
  My Comic/
    project.json   ← pages, panels, notes, image placement, bubbles
    images/        ← copies of every image you added
```

Images are copied in when you add them, so moving or deleting the originals never breaks a page. Deleting a comic moves its folder to the trash. Back up or sync the folder like any other files.

---

## How it works

**Comics → pages → page editor.** The home screen lists your comics. A comic shows its pages as thumbnails with a status (Planning, Placing art, Lettering, Done) and a progress bar. Drag pages to reorder them, and use the tile buttons to rename, insert after, duplicate or delete. The page editor has two modes, **✎ Plan** and **🧩 Assemble**. **Tab** switches between them.

### Plan: panels and what goes in them

- The page shows numbered panels. On the right, each panel gets a card with:
  - a **shot type** drop-down (establishing, wide, medium, close-up, over the shoulder, POV, low angle…). Its short code, such as CU, appears next to the panel number on the page;
  - a **description** box for what we see;
  - a **dialogue** box, one line each (`NAME: line`, `CAPTION: …`, `SFX: …`).
  
  Both boxes grow as you write. Page notes and layouts fold away above the cards, so the descriptions get the room.
- **Panels behave like vector shapes:**
  - **Drag a corner** to reshape the panel. Edges lean towards clean angles, 90° first and lightly 45°, and corners snap to margins, gutters and other panels' edges.
  - **Drag an edge** to move just that side. Straight edges stay straight.
  - **Drag inside a panel** to move it with all four corners, along with its images and bubbles.
  - **Double-click an edge** to add a corner. Select a corner and press **Delete** to remove it.
  - Hold **Alt** to switch snapping off while you drag, or turn it off with 🧲.
- **Adding panels:** drag on an empty part of the page, use **＋ Add panel** (fills the free space at the bottom), or press **P** to draw one anywhere.
- **Splitting panels:**
  - **✂ Cut (K):** drag a line across one or more panels. It snaps straight near 0°/90° and opens a gutter of the right width.
  - With a panel selected, the 2/3 row and column buttons split it evenly.
- **Layouts:** presets for the common pages (splash, tiers, grids, 2·1·2, big top, slanted tiers…). **★ Save this layout** keeps your own, and saved layouts are available in every comic. Applying a layout keeps the notes and art by panel number.
- **Guides:** set a number of columns and rows (in the planner, or in the comic settings). They divide the area inside the margin into even cells spaced by the gutter, show as faint cyan cells, and panel edges snap to them. ▦ shows or hides them.
- **Script out:** *⧉ Copy* puts the page's planning texts on the clipboard as Markdown, *⤓ .md* saves them as a file, and *🖼 Page + script* saves one image with the page preview (panels numbered, shot codes shown) next to its script. **📝 Script** on the comic's page list shows the whole comic's script for copying or saving.
- **⇅ Renumber** orders panels top to bottom, left to right (or right to left for manga, set in the comic settings). ▲▼ change the order by hand.

### Spacing

**⚙ Comic settings** set:
- the page size;
- the **margin**, the distance from the panel borders to the edge of the canvas;
- the **gutter**, the space between panels. It follows the margin until you turn that off;
- the border width and colour, the page and empty-panel colours, the row and column guides, and the reading direction.

A switch at the bottom makes these the **defaults for new comics**. You can also set the defaults directly under ☰ Settings → New comics: page size, margin, gutter, border and guides.

There is no print bleed, since this is for digital comics.

### Assemble: art in the panels

- The **Images** column is the comic's image library.
  - Add images with **＋ Add**, by dropping files from your file manager, or by pasting.
  - Drag an image onto a panel, or select a panel and click the image.
  - Dropping several files onto a panel fills the next empty panels too.
  - The badge shows how often an image is used.
- Each panel is a **stencil**: images can be moved, scaled from the corners, rotated with the round knob (Shift: 15° steps; it settles on 0°/90°) and flipped (F), and they only ever show inside their own panel. While an image is selected, the part hidden by the stencil shows faintly so you can place it with care.
- Several images can share a panel. Order them in the side panel.
- **Fill panel**, **Fit** and **1:1** reset the placement. Images can also be moved to another panel.
- The script you wrote in Plan is shown beside the panel you're working on. Click 💬 next to a dialogue line to drop it onto the panel as a speech bubble (CAPTION lines become caption boxes, SFX lines become bursts).

### Speech bubbles

- **💬 (T)**, then click and type. Esc or Ctrl+Enter finishes. Double-click a bubble to edit it.
- **Shapes:** oval, rounded box, thought cloud, shout/burst, whisper (dashed) and caption box.
- **Fonts:** Comic Neue, Patrick Hand, Kalam or Bangers are bundled, and *Other…* takes any font installed on your system. You can also set the size, bold/italic, alignment and colours.
- **Size:** by default a bubble picks a line width that gives it a pleasant shape. Drag a **corner** to size it yourself: the text rewraps to the width, and the bubble never gets smaller than the text plus the **minimum padding**. Double-click a corner, or use **↺ Auto size**, to go back to automatic.
- **Tails** are sized to the bubble by default, so a big bubble gets a bigger tail.
  - Drag the **pink dot** to aim the tail. It keeps pointing there when you move the bubble.
  - Drag the **yellow diamond** to choose where the tail leaves the bubble.
  - Width and curve can be adjusted. **↺ Default** brings back the automatic tail, and double-clicking a handle resets just that handle.
- **Thought clouds** have evenly sized bumps all the way round, with a trail of shrinking ellipses as their tail.
- **Chains (C):** the next bubble of the same speaker goes into the same bubble group. A group is one vector shape, so the bubbles join cleanly:
  - **Trail:** a slim band between two bubbles;
  - **Merge:** the bubbles fuse into one another.
  
  Each link can be shaped:
  - a **yellow diamond** at each end sets where it meets that bubble;
  - the blue **＋** (or a double-click on the link) adds a **bend point**, up to three, and each one can be dragged to steer the curve;
  - double-clicking a handle removes or resets it, and **↺** straightens the whole link.
  
  Bend points move along with the bubbles. Switch a link between trail and merge, or cut it, in the side panel. Shift-drag moves the whole group.
- **Over or under the stencil:** bubbles normally sit over the panels and can cross gutters. **Under the stencil** puts a group inside a panel, clipped by it. **Edge meets the panel border** then cuts the bubble at the panel edge and gives it its own outline there, instead of letting it slide under the border.

### Export

**⤓ Export** (Ctrl+E):
- This page, all pages, or only the pages marked done;
- PNG, JPG or WebP (several pages go into a folder you pick, numbered), **CBZ** (comic archive with ComicInfo.xml) or **PDF**;
- for planning: **Script (.md)**, one Markdown file with the chosen pages' notes, shots, descriptions and dialogue, or **Page + script image**, one image per page with the preview and its script side by side;
- 50–200% size.

## Shortcuts

| Key | Does |
|---|---|
| Tab | Plan ⇄ Assemble |
| V / P / K | Select · draw panel · cut panels (Plan) |
| T / C / I | Speech bubble · chain a bubble · add images (Assemble) |
| Ctrl Z / Ctrl Shift Z | Undo / redo (per page) |
| Delete | Delete the selected panel, corner, image or bubble |
| Ctrl D | Duplicate the selection |
| Arrows | Nudge (Shift: 10 px) |
| [ ] | Rotate the selected image 1° (Shift: 15°) |
| F | Flip the selected image |
| Wheel, + / − | Zoom (at the pointer) |
| Space + drag, middle drag, Shift/Alt + wheel | Pan |
| 0 | Fit the page |
| PgUp / PgDn | Previous / next page |
| Ctrl S / Ctrl E | Save now / export |

**Middle-click paste:** on Linux a middle click pastes whatever text was last highlighted. ☰ Settings → *Block middle-click paste* (on by default) stops that inside Comix Assembly. Middle-drag still pans the page.

Everything saves automatically. A pen tablet (or a tablet through Weylus) works like a mouse: pen down drags, and the shortcuts work from a controller mapped to keys.

## Project layout

```
desktop/        Electron shell: projects folder, file dialogs, save-before-close
index.html      entry point
css/app.css     layout and components
js/main.js      top bar and navigation
js/home.js      comics and pages views, layout picker, settings dialogs
js/editor.js    page editor: canvas, zoom/pan, undo, keyboard
js/plan.js      Plan mode: panel editing, snapping, cuts, layouts, panel notes
js/assemble.js  Assemble mode: image library, stencilled images, speech bubbles
js/bubbles.js   bubble geometry, tails, trails/merges, drawing
js/render.js    draws a page (shared by the editor, thumbnails and export)
js/layouts.js   layout presets and saved layouts
js/export.js    PNG/JPG/WebP, CBZ and PDF export
js/store.js     projects and images (folders on desktop, IndexedDB on the web)
js/geom.js      polygon maths (insets, splits)
js/themes.js    themes from TrueScribe
fonts/          bundled OFL fonts
```
