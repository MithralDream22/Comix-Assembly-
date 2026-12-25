# Comix Assembly

Plan and assemble comic pages from your own art. You shape the panels, write down what happens in each one, fill them with images and letter the page with speech bubbles. Made for digital comics. It runs as a Linux desktop app and as an Android app (built for landscape: tablets and phones turned sideways), and comics move between them as `.comix` project files.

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
| [Capacitor](https://capacitorjs.com) — the Android app | Ionic and Capacitor contributors | MIT | [GitHub Sponsors](https://github.com/sponsors/ionic-team) |
| [Fontsource](https://fontsource.org) — packaging of the fonts above | Fontsource contributors | MIT | [Open Collective](https://opencollective.com/fontsource) |

Comix Assembly's own source code is MIT. The fonts keep their SIL Open Font License (`LICENSES/`).

---

## Running it

### Linux desktop app (AppImage)

1. Download `Comix-Assembly-<version>-x86_64.AppImage` from the [Releases](https://github.com/MithralDream22/Comix-Assembly-/releases) page.
2. Make it executable (`chmod +x Comix-Assembly-*.AppImage`, or *Properties → Allow executing as program*) and run it.
3. Optional: [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) or AppImageLauncher adds it to your application menu.

**If it does not start:**
- *"AppImages require FUSE"* (Ubuntu 22.04 and newer): install `libfuse2` (`libfuse2t64` on 24.04), or run it with `--appimage-extract-and-run`.
- *Sandbox / namespace error* (Ubuntu 24.04's AppArmor): run it with `--no-sandbox`, or allow the app in AppArmor.

Build it yourself with Node.js 22: `npm ci && npm run dist` (the AppImage lands in `dist/`). `npm start` runs it without packaging. Pushing a tag such as `v0.1.1` makes GitHub Actions build the AppImage and attach it to a release.

### Android app (APK)

1. Download `Comix-Assembly-<version>-android.apk` from the [Releases](https://github.com/MithralDream22/Comix-Assembly-/releases) page (or from the latest run in the Actions tab).
2. Open it on the device and allow installing from this source when Android asks.

The app runs in landscape. On a phone or small tablet the side panels open over the page: the two panel buttons in the tool column show and hide them. Two fingers pan and zoom the page. The back button closes dialogs, then goes back from a page to the comic and from the comic to the list. Exports and project files open Android's share sheet, so you can save them to Files or Drive or send them to another app.

**Building the APK:** `npm ci && npm run android:apk` (needs JDK 21 and the Android SDK). The GitHub workflow builds it on every push.

**Signing:** to update an installed app, a new APK must be signed with the same key. Add these four repository secrets (Settings → Secrets and variables → Actions) and every build is signed with your key: `ANDROID_KEYSTORE_BASE64` (the keystore file, base64-encoded), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without them the workflow makes a debug-signed APK instead (named `…-android-debug.apk`), which installs fine but can't update an APK signed with your key. Never commit the keystore.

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

## Notes

**📝 Notes** (on the comic's page list, and in the top bar while editing) holds notes in Markdown: headings, **bold**, lists, checklists you can tick in the preview, quotes, links and images. Write, Split and Read switch between the text, both side by side, and the finished look.

- **This comic:** notes kept inside the comic. They travel with its `.comix` project file.
- **AI Atelier · <project>:** the notes of the AI Atelier project this comic is linked to (the project picked in its Atelier filter, or chosen right in the notes list). They live in AI Atelier, so both apps show and edit the same notes. Changes made in AI Atelier show up within a few seconds; if both apps changed a note at once, you choose which version to keep. This needs AI Atelier on the same device: 1.5 or newer running on the desktop, or AI Atelier for Android 1.6 or newer.
- **🖼 Images** opens the image picker, with AI Atelier's images and this comic's own. Pick as many as you like, then Insert. In a comic note an AI Atelier image is copied into the comic first. A shared note can only show images that are in AI Atelier.

## Moving comics between devices: project files

**⇪** on a comic (in the list, or **⇪ Project file** in its overview) saves the whole comic as one `.comix` file: pages, panels, script, bubbles and every image. **⇩ Open project file** on the home screen brings it in on another device. You can also drop a `.comix` file onto the home screen on the desktop. If that comic is already on the device, you choose whether to replace it or keep both. A `.comix` file is an ordinary zip (`project.json` plus `images/`), so nothing is locked away.

## How it works

**Comics → overview → Script / Assemble.**

- **The overview** shows a comic's pages as **spreads**, in reading order: the cover alone, then facing pages, mirrored for right-to-left comics. There is also a **grid** view with rename, insert, duplicate and delete on each page. Drag a page onto another to move it there.
  - Along the top are totals: pages done, panels, lines lettered and images.
  - The status chips filter the pages.
  - The **Before you export** list catches dialogue that isn't on the page yet, panels with no image, images enlarged past 150%, bubbles at the page edge, panels without a description and pages still in planning. Click one to jump to the page.
- **Script** is writer mode: the whole comic as one script.
  - Each page has its notes, and each panel has a shot type, a description and dialogue lines (NAME and line). Enter starts the next line, and names you have used are suggested.
  - An outline on the left jumps between pages and panels.
  - On the right, a live preview of the page (with big panel numbers) highlights the panel you're writing, and a cast list counts each character's lines.
  - **▦ Layout…** under the preview (or a click on the preview) picks a layout for that page. What you wrote carries over by panel number.
  - **＋ Panel** splits the page's largest panel.
- **Assemble** works on one page: images, bubbles and, when you switch it on, the panels themselves.

### Assemble: the left column

Tabs for **Pages** (every page with its status; tap one to switch, **＋ Page** to add one), **Layers**, **Images** (this comic's) and **Atelier** (your AI Atelier library). The column stays put while you edit panels.

### Editing panels (in Assemble)

Panels only change shape when you ask for it: press **Tab**, or the **▦ Edit panels** button at the top of the tool column. The page gets a coloured frame while it's on; **Tab**, **Esc** or the button again turns it off.

- Selecting a panel brings up a **floating bar** next to it with the shot type, split into rows or columns, duplicate, straighten and delete.
- The first line of each description shows inside its panel on the page.
- Along the bottom are **chips** for snapping, guides, and margin and gutters.
- The sidebar has two tabs: **Page** (name, status, notes, panel tools, guides, script out) and **Layouts**.
- **Panels behave like vector shapes:**
  - **Drag a corner** to reshape the panel. Edges lean towards clean angles, 90° first and lightly 45°, and corners snap to margins, gutters and other panels' edges.
  - **Drag an edge** to move just that side. Straight edges stay straight.
  - **Drag inside a panel** to move it with all four corners, along with its images and bubbles.
  - **Double-click an edge** to add a corner. Select a corner and press **Delete** to remove it.
  - **Slanted gutters:** a corner, a slanted edge, or a whole panel being moved near a slanted neighbour snaps onto the line exactly one gutter away from that neighbour's facing edge, so the gutter stays even. A corner also keeps its straight edge level while it slides along that line.
  - Snapping is gentle: it only takes over within a few pixels on screen, so you can place things close to a line without being pulled onto it. Corners also snap to one gutter's distance from other panels' corners, across and down, for lining things up by hand.
  - Hold **Alt** to switch snapping off while you drag, or turn it off with 🧲.
- **Adding panels:** drag on an empty part of the page, use **＋ Add panel** (fills the free space at the bottom), or press **P** to draw one anywhere.
- **Splitting panels:**
  - **✂ Cut (K):** drag a line across one or more panels. It snaps straight near 0°/90° and opens a gutter of the right width.
  - With a panel selected, the 2/3 row and column buttons split it evenly.
- **Layouts:** presets for the common pages (splash, tiers, grids, 2·1·2, big top) and slanted and split ones (diagonal split, slashed columns, zig-zag tiers, split tiers, cross cut, wedge, stepped, impact…). They're also in Script. **★ Save this layout** keeps your own, and saved layouts are available in every comic. Applying a layout keeps the notes and art by panel number.
- **Guides:** set a number of columns and rows (in the Page tab while editing panels, or in the comic settings). They divide the area inside the margin into even cells spaced by the gutters, show as faint cyan cells, and panel edges snap to them. ▦ shows or hides them.
- **Script out:** *⧉ Copy* puts the page's planning texts on the clipboard as Markdown, *⤓ .md* saves them as a file, and *🖼 Page + script* saves one image with the page preview (panels numbered, shot types shown) next to its script. **📝 Script** on the comic's page list shows the whole comic's script for copying or saving.
- **⇅ Renumber** orders panels top to bottom, left to right (or right to left for manga, set in the comic settings). ▲▼ change the order by hand.

### Spacing

**⚙ Comic settings** set:
- the page size;
- the **margin**, the distance from the panel borders to the edge of the canvas;
- the **gutters**, the space between panels: **vertical ↔** (between panels side by side) and **horizontal ↕** (between tiers) can differ. Slanted gutters get a blend of the two by their angle. Both follow the margin until you turn that off;
- the border width and colour, the page and empty-panel colours, the row and column guides, and the reading direction.

A switch at the bottom makes these the **defaults for new comics**. You can also set the defaults directly under ☰ Settings → New comics: page size, margin, gutter, border and guides.

There is no print bleed, since this is for digital comics.

### Assemble: art in the panels

- On the left, **Layers** lists every panel with its images and bubbles, as a tree. Click a row to select it, and drag rows to restack them. **Images** is the image library:
  - Add images with **＋ Add**, by dropping files from your file manager, or by pasting.
  - Drag an image onto a panel, or select a panel and click the image.
  - **＋ Image** on a selected panel (or a double-click on an empty one) opens the **image picker**: a big pop-up with AI Atelier and this comic's images, a slider for the thumbnail size and **From files…**. Clicking an image puts it into the panel. On phones it fills the screen.
  - Dropping several files onto a panel fills the next empty panels too.
  - The badge shows how often an image is used.
- **🗂️ Atelier** (desktop app while [AI Atelier](https://github.com/MithralDream22/ai-atelier) runs, or the Android app with AI Atelier for Android 1.6+ installed) looks up images in your AI Atelier library:
  - Pick an AI Atelier **project** and the **statuses** you want (Final · pre-upscale and Final · upscaled to start with), plus ★ favourites only and a prompt search if you like.
  - Click an image to put it into the selected panel, or drag it onto any panel. It's copied into the comic, so the comic keeps working without AI Atelier.
  - **⤢** opens the same list in the big image picker.
  - ✓ marks images this comic already uses. The filter is saved with the comic, so each comic stays linked to its AI Atelier project.
  - On Android, Comix Assembly reaches AI Atelier for Android through its link provider; AI Atelier needs to have been given access to your images first.
- Each panel is a **stencil**: images can be moved, scaled from the corners, rotated with the round knob (Shift: 15° steps; it settles on 0°/90°) and flipped (F), and they only ever show inside their own panel. While an image is selected, the part hidden by the stencil shows faintly so you can place it with care.
- Several images can share a panel. Order them in the side panel.
- **Fill panel**, **Fit** and **1:1** reset the placement. Images can also be moved to another panel.
- On the right, **Lettering** is a checklist of the page's dialogue with a progress bar. Each line shows **Placed** (click to select its bubble) or **Place**, which drops it onto its panel as a bubble (CAPTION lines become caption boxes, SFX lines become bursts). **Properties** holds every setting of the selected image, bubble or panel.
- A **floating inspector** follows the selection:
  - for a bubble: shape, text size, bold, over or under the stencil, chain, edit, delete;
  - for an image: fill, fit, flip, straighten, delete;
  - for an empty panel: add an image, or start a bubble.
- The script you wrote is shown beside the panel you're working on. Click 💬 next to a dialogue line to drop it onto the panel as a speech bubble (CAPTION lines become caption boxes, SFX lines become bursts).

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
- **Layer**, three ways for a bubble group to sit:
  - **Under:** inside its panel, under the panel border. Whatever runs past the edge is hidden.
  - **Contained:** inside its panel, and where it meets the edge its outline runs along the panel border (the border becomes the bubble's edge; with no border, the bubble draws its own line there).
  - **Above:** over the panel borders and gutters, free to run into another panel.

### Export

**⤓ Export** (Ctrl+E):
- This page, all pages, or only the pages marked done;
- PNG, JPG or WebP (several pages go into a folder you pick, numbered), **CBZ** (comic archive with ComicInfo.xml) or **PDF**;
- for planning: **Script (.md)**, one Markdown file with the chosen pages' notes, shots, descriptions and dialogue, or **Page + script image**, one image per page with the preview and its script side by side;
- 50–200% size.

## Shortcuts

| Key | Does |
|---|---|
| Tab | Edit panels on / off (Assemble) |
| V / P / K | Select · draw panel · cut panels (while editing panels) |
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
js/main.js      top bar, navigation, Android back button
js/writer.js    Script (writer) mode
js/projfile.js  .comix project files (export / import)
js/platform.js  desktop / Android / web differences (sharing files on Android)
android/        the Android app (Capacitor); scripts/build-web.mjs copies the app into www/ for it
js/home.js      comics and pages views, layout picker, settings dialogs
js/editor.js    page editor: canvas, zoom/pan, undo, keyboard
js/plan.js      Panel editing (toggled in Assemble): shapes, snapping, cuts, layouts
js/notes.js     Notes: comic notes and the linked AI Atelier project's shared notes
js/markdown.js  Small, safe Markdown renderer for notes
js/picker.js    AI Atelier browser and the image picker pop-up
js/assemble.js  Assemble mode: image library, AI Atelier tab, stencilled images, speech bubbles
js/atelier.js   AI Atelier as an image source (desktop link; prepared for an Android plugin)
js/bubbles.js   bubble geometry, tails, trails/merges, drawing
js/render.js    draws a page (shared by the editor, thumbnails and export)
js/layouts.js   layout presets and saved layouts
js/export.js    PNG/JPG/WebP, CBZ and PDF export
js/store.js     projects and images (folders on desktop, IndexedDB on the web)
js/geom.js      polygon maths (insets, splits)
js/themes.js    themes from TrueScribe
fonts/          bundled OFL fonts
```
