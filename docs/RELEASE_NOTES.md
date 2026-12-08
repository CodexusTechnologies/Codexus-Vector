## Codexus Vector 1.1

A major update that adds multiple artboards, eight new tools, live effects, distortions, image tracing and professional typography, together with a full automated test suite.

### Downloads

<table>
  <tr><th>Device</th><th>File</th></tr>
  <tr><td>Windows 10 and 11</td><td>CodexusVector_Windows_Setup_x64.exe (installer) or CodexusVector_Windows_Portable.exe</td></tr>
  <tr><td>macOS (Apple silicon and Intel)</td><td>CodexusVector_macOS_Universal.dmg</td></tr>
  <tr><td>Android</td><td>CodexusVector_Android.apk (CodexusVector_Android.aab for Google Play)</td></tr>
  <tr><td>iPhone and iPad</td><td>CodexusVector_iOS_Unsigned.ipa</td></tr>
  <tr><td>HarmonyOS</td><td>CodexusVector_HarmonyOS_Project.zip (open in DevEco Studio)</td></tr>
  <tr><td>Linux</td><td>CodexusVector_Linux_x86_64.AppImage or CodexusVector_Linux_amd64.deb</td></tr>
  <tr><td>Web</td><td>CodexusVector_Web.zip, or open the web app from the README</td></tr>
</table>

### New

* Multiple artboards with the Artboard tool, an Artboards panel, multi page PDF and zip export
* New tools: Shape Builder, Knife, Scissors, Eraser, Rotate, Reflect, Gradient and Artboard
* Live Drop Shadow and Outer Glow effects
* Warp, Pucker and Bloat, Twist, Roughen and Zig Zag with live preview
* Offset Path, Round Corners and Add Anchor Points
* Radial, grid and mirror Repeat, Blend and Transform Each
* Image Trace
* Seven built in typefaces, Create Outlines and Text on Path
* Gradients with unlimited color stops
* Ruler guides with snapping
* WebP export

### Fixed

* Text in PDF exports now keeps its exact font and weight
* PNG, JPG and SVG exports show the correct fonts on computers without those fonts installed
* Renaming layers by double click works reliably
* Double clicking a group always enters it, and Escape leaves it
* Circles and ellipses in imported SVG files are fully editable paths
* Divide now splits three or more overlapping shapes correctly
* Placed images no longer reappear after an undo or an effect preview
* Outline Stroke produces exact outlines for curves, corners and caps

### Quality

* 46 automated end to end tests cover every tool, command, panel and export format and run on every change.
