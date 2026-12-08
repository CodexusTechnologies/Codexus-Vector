// Codexus Vector entry point.
import './styles/app.css';
import { editor, paper } from './core/editor.js';
import { history, deserialize, loadAutosave, newDocument, DEFAULT_SWATCHES } from './core/document.js';
import { initRender, renderUnder, drawOverlay } from './core/render.js';
import { initInput, setTool } from './core/input.js';
import { initShortcuts, run, commands } from './core/commands.js';
import { openFileObject, importSVGText, placeImage, openDocumentText } from './core/io.js';
import { selectTool } from './tools/select.js';
import { directTool } from './tools/direct.js';
import { penTool } from './tools/pen.js';
import { pencilTool, brushTool, rectangleTool, ellipseTool, polygonTool, starTool, lineTool } from './tools/draw.js';
import { textTool } from './tools/text.js';
import { handTool, zoomTool, eyedropperTool } from './tools/misc.js';
import { buildShell } from './ui/shell.js';
import { buildPanels } from './ui/panels.js';
import { initAppDialogs } from './ui/appdialogs.js';
import { toast } from './ui/dialogs.js';
import { loadSample } from './core/sample.js';
import { artboardTool, scissorsTool, knifeTool, eraserTool, shapeBuilderTool, rotateTool, reflectTool, gradientTool } from './tools/advanced.js';
import { initEffects, refreshEffects } from './core/effects.js';
import { initGuides } from './core/guides.js';
import { registerFonts } from './core/fonts.js';
import './ui/features.js';

function boot() {
  const root = document.getElementById('app');
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('canvas');
  editor.doc.swatches = [...DEFAULT_SWATCHES];

  try {
    const prefs = JSON.parse(localStorage.getItem('codexus-vector:prefs') || '{}');
    Object.assign(editor.settings, prefs);
  } catch { /* first run */ }
  document.documentElement.dataset.theme = editor.settings.theme;

  editor.setup(canvas, stage);
  Object.assign(editor.tools, {
    select: selectTool, direct: directTool, pen: penTool, pencil: pencilTool, brush: brushTool,
    rectangle: rectangleTool, ellipse: ellipseTool, polygon: polygonTool, star: starTool, line: lineTool,
    text: textTool, eyedropper: eyedropperTool, hand: handTool, zoom: zoomTool,
    artboard: artboardTool, scissors: scissorsTool, knife: knifeTool, eraser: eraserTool,
    shapebuilder: shapeBuilderTool, rotate: rotateTool, reflect: reflectTool, gradient: gradientTool
  });
  // Transform tools follow the selection when idle.
  editor.on('selection', () => {
    const t = editor.tools[editor.toolName];
    if ((t === rotateTool || t === reflectTool) && !t.mode) t.activate();
  });

  initRender(document.getElementById('under'), document.getElementById('ruler-h'), document.getElementById('ruler-v'));
  buildShell(root);
  buildPanels(document.getElementById('panels'));
  initAppDialogs();
  initInput();
  initShortcuts();
  initEffects();
  initGuides(document.getElementById('ruler-h'), document.getElementById('ruler-v'));
  registerFonts().then(() => { editor.view.update(); refreshEffects(); });

  const resize = () => {
    const r = stage.getBoundingClientRect();
    editor.view.viewSize = new paper.Size(Math.max(1, r.width), Math.max(1, r.height));
    if (!editor.viewTouched) editor.fitArtboard();
    renderUnder();
    drawOverlay();
  };
  new ResizeObserver(resize).observe(stage);
  resize();

  // Persist light weight preferences.
  editor.on('settings', () => {
    const { showGrid, showGuides, lockGuides, eraserSize, moveArtworkWithArtboard, snapToGrid, smartGuides, gridSize, rulers, theme, fill, stroke, strokeWidth, fillType, gradient, cornerRadius, sides, points, innerRatio, smoothing, fontFamily, fontSize, fontWeight } = editor.settings;
    try { localStorage.setItem('codexus-vector:prefs', JSON.stringify({ showGrid, showGuides, lockGuides, eraserSize, moveArtworkWithArtboard, snapToGrid, smartGuides, gridSize, rulers, theme, fill, stroke, strokeWidth, fillType, gradient, cornerRadius, sides, points, innerRatio, smoothing, fontFamily, fontSize, fontWeight })); } catch { /* ignore */ }
  });
  editor.on('layout', () => setTimeout(resize, 220));

  // Restore the last session or show the welcome screen.
  const params = new URLSearchParams(location.search);
  const saved = loadAutosave();
  if (params.has('sample')) {
    loadSample();
  } else if (saved && !params.has('fresh')) {
    try {
      deserialize(saved);
      history.reset();
      editor.emit('doc');
      setTimeout(() => toast('Restored your last session'), 400);
    } catch (err) {
      console.warn(err);
      newDocument();
    }
  } else {
    newDocument({ name: 'Untitled', width: 1080, height: 1080 });
    if (!params.has('nowelcome')) setTimeout(() => editor.emit('dialog', 'welcome'), 150);
  }
  setTool('select');
  editor.fitArtboard();
  editor.emit('settings');
  editor.emit('history');

  // Drag and drop files onto the canvas.
  stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('drop'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('drop'));
  stage.addEventListener('drop', async (e) => {
    e.preventDefault();
    stage.classList.remove('drop');
    const rect = editor.canvas.getBoundingClientRect();
    const at = editor.view.viewToProject(new paper.Point(e.clientX - rect.left, e.clientY - rect.top));
    for (const f of e.dataTransfer.files) {
      const n = f.name.toLowerCase();
      if (n.endsWith('.cxv')) await openFileObject(f);
      else if (n.endsWith('.svg')) importSVGText(await f.text(), f.name, { at });
      else if (f.type.startsWith('image/')) await placeImage(f, at);
    }
  });

  // Clipboard events (native menus on desktop deliver these instead of key presses).
  const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
  window.addEventListener('copy', (e) => { if (!typing(e) && editor.selection.length) { e.preventDefault(); run('edit.copy'); } });
  window.addEventListener('cut', (e) => { if (!typing(e) && editor.selection.length) { e.preventDefault(); run('edit.cut'); } });
  // Paste images or SVG markup from the system clipboard.
  window.addEventListener('paste', async (e) => {
    if (typing(e)) return;
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); for (const f of files) if (f.type.startsWith('image/')) await placeImage(f); return; }
    const text = e.clipboardData?.getData('text/plain') || '';
    if (/^\s*(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(text) && !editor.clipboard) { e.preventDefault(); importSVGText(text, 'Pasted SVG'); return; }
    if (editor.clipboard) { e.preventDefault(); run('edit.paste'); }
  });

  window.addEventListener('beforeunload', (e) => {
    if (editor.dirty && window.codexusDesktop) { e.preventDefault(); e.returnValue = ''; }
  });

  // Desktop shell integration (Electron menu and file associations).
  if (window.codexusDesktop) {
    window.codexusDesktop.onCommand((id) => run(id));
    window.codexusDesktop.onOpenFile(({ name, content }) => openDocumentText(content, name));
    document.body.classList.add('is-desktop');
  }
  document.body.classList.add('ready');
  window.codexus = { editor, run, commands, history };
}

boot();
