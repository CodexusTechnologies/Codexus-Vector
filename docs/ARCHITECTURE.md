# Codexus Vector architecture

Codexus Vector is one editor written in modern JavaScript and packaged for every platform. Keeping a single code base means every feature, fix and improvement reaches all devices on the same day.

## Layers of the system

<table>
  <tr><th>Package</th><th>Folder</th><th>Produces</th></tr>
  <tr><td>Editor</td><td>src/</td><td>One build: dist/index.html</td></tr>
  <tr><td>Desktop shell</td><td>desktop/</td><td>Windows, macOS and Linux installers</td></tr>
  <tr><td>Android project</td><td>android/</td><td>APK and Play Store bundle</td></tr>
  <tr><td>iOS project</td><td>ios/</td><td>iPhone and iPad app</td></tr>
  <tr><td>HarmonyOS project</td><td>harmonyos/</td><td>ArkTS app with an ArkWeb view</td></tr>
  <tr><td>Web</td><td>dist/</td><td>GitHub Pages or any static host</td></tr>
</table>

The build is a single self contained HTML file. This choice lets the exact same file load from a web server, from the local disk inside the desktop app, from the Android and iOS app bundles and from the HarmonyOS rawfile resources without any path or module loading differences.

## Inside the editor

<table>
  <tr><th>Module</th><th>Responsibility</th></tr>
  <tr><td>src/core/editor.js</td><td>Central state: the scene graph, layers, selection, view (zoom and pan), settings and a small event bus that keeps the interface in sync.</td></tr>
  <tr><td>src/core/document.js</td><td>Document serialization to the .cxv format, the undo and redo history (snapshots of the whole document, up to 150 steps), autosave and canvas presets.</td></tr>
  <tr><td>src/core/render.js</td><td>Everything drawn around the artwork: pasteboard, artboard, transparency checkerboard, grid, rulers, selection frames, handles, hover outlines, marquee and smart guides.</td></tr>
  <tr><td>src/core/input.js</td><td>Unified pointer handling for mouse, pen and touch through Pointer Events, double click detection, stylus pressure, two finger pinch and pan, wheel zoom and Space to pan.</td></tr>
  <tr><td>src/core/commands.js</td><td>The command registry. Every menu item, shortcut and palette entry is a command with an id, label, shortcut, enabled state and action. Path operations, arrange, align and layer commands are implemented here.</td></tr>
  <tr><td>src/core/io.js</td><td>Import of .cxv, SVG and images, export of SVG, PNG, JPG and vector PDF.</td></tr>
  <tr><td>src/core/platform.js</td><td>One saving and opening API with a backend per platform: native save dialogs on desktop and in Chromium browsers, Filesystem and the share sheet on Android and iOS, a native bridge on HarmonyOS, and downloads everywhere else.</td></tr>
  <tr><td>src/core/geometry.js</td><td>Planar division (Divide and Shape Builder), Offset Path, Outline Stroke, Round Corners, distortions and warps, Blend and Repeat.</td></tr>
  <tr><td>src/core/fonts.js</td><td>Bundled typefaces, glyph outlines for Create Outlines, Text on Path and faithful exports, and font embedding for SVG.</td></tr>
  <tr><td>src/core/effects.js</td><td>Live Drop Shadow and Outer Glow, rendered at the correct size for every zoom level and exported as SVG filters.</td></tr>
  <tr><td>src/core/guides.js</td><td>Ruler guides: creation from rulers, moving, deleting and snapping.</td></tr>
  <tr><td>src/ui/features.js</td><td>Feature commands with live preview dialogs: effects, distortions, path tools, Blend, Repeat, Transform Each, Image Trace, type and artboard commands.</td></tr>
  <tr><td>tests/e2e.py</td><td>End to end test suite that drives the real app in a browser.</td></tr>
  <tr><td>src/tools/</td><td>Each tool is an object with down, drag, up and move handlers plus optional key handling and activation hooks.</td></tr>
  <tr><td>src/ui/</td><td>Menu bar, tool rail, options bar, status bar, panels, dialogs, command palette and the icon set.</td></tr>
</table>

## Geometry engine

Vector geometry, hit testing, bezier math, boolean path operations, path simplification and SVG parsing and writing are provided by Paper.js, a mature open source vector graphics library. The artwork is rendered to an HTML canvas with full device pixel ratio support, while the pasteboard, artboard, grid and rulers are drawn on separate canvases so they never mix with the artwork.

## Document format

A .cxv file is JSON:

```json
{
  "format": "codexus-vector",
  "version": 2,
  "name": "Sunset Poster",
  "artboards": [{ "name": "Poster", "x": 0, "y": 0, "width": 1200, "height": 800, "background": "#0f1124", "transparent": false }],
  "activeArtboard": 0,
  "guides": [{ "axis": "y", "pos": 400 }],
  "swatches": ["#ffa72a", "#1f2236"],
  "activeLayer": 2,
  "layers": [ ["Layer", { "name": "Sky", "children": [] }] ]
}
```

Each layer holds the full scene graph of its objects, including paths, compound paths, groups, clip groups, text and embedded images. Effects are stored on each object. Version 1 files (one artboard) open automatically and are upgraded on save.

## Platform bridges

* **Desktop**: `window.codexusDesktop` receives menu commands and files opened from the operating system.
* **Android and iOS**: Capacitor Filesystem and Share plugins save files and open the share sheet.
* **HarmonyOS**: `window.codexusHarmony.saveFile(name, base64)` is registered by the ArkTS page and opens the system document picker.

## Continuous delivery

`.github/workflows/release.yml` builds all packages in parallel on Linux, Windows and macOS runners when a version tag is pushed, then publishes them as one GitHub Release. `ci.yml` checks every push, and `pages.yml` publishes the web version.
