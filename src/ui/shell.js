// Application shell: menu bar, tool rail, options bar, status bar.
import { editor } from '../core/editor.js';
import { commands, run, keyLabel, TOOL_KEYS } from '../core/commands.js';
import { setTool } from '../core/input.js';
import { history } from '../core/document.js';
import { platform } from '../core/platform.js';
import { el } from './dialogs.js';
import { icon } from './icons.js';

export const MENUS = [
  { label: 'File', items: ['file.new', 'file.open', 'file.sample', '-', 'file.save', 'file.saveAs', '-', 'file.place', 'file.export', '-', 'file.setup', 'file.reset'] },
  { label: 'Edit', items: ['edit.undo', 'edit.redo', '-', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.pasteInPlace', 'edit.duplicate', 'edit.delete', '-', 'edit.selectAll', 'edit.selectAllLayers', 'edit.deselect', 'edit.selectSameFill'] },
  { label: 'Object', items: ['object.group', 'object.ungroup', '-', 'arrange.front', 'arrange.forward', 'arrange.backward', 'arrange.back', '-', 'object.transformEach', 'object.flipH', 'object.flipV', 'object.rotateCW', 'object.rotateCCW', '-', 'object.repeatRadial', 'object.repeatGrid', 'object.repeatMirror', 'object.blend', '-', 'object.clip', 'object.releaseClip', 'object.imageTrace', '-', 'object.lock', 'object.unlockAll', 'object.hide', 'object.showAll', '-', 'layer.new', 'layer.delete', 'layer.moveSelection'] },
  { label: 'Path', items: ['path.unite', 'path.subtract', 'path.intersect', 'path.exclude', 'path.divide', '-', 'path.compound', 'path.releaseCompound', '-', 'path.offset', 'path.outline', 'path.roundCorners', '-', 'path.join', 'path.close', 'path.addAnchors', 'path.simplify', 'path.smooth', 'path.flatten', 'path.reverse'] },
  { label: 'Type', items: ['tool.text', '-', 'type.outlines', 'type.onPath'] },
  { label: 'Effect', items: ['effect.shadow', 'effect.glow', 'effect.clear', '-', 'effect.warp', 'effect.pucker', 'effect.twist', 'effect.roughen', 'effect.zigzag'] },
  { label: 'Align', items: ['align.left', 'align.hcenter', 'align.right', 'align.top', 'align.vcenter', 'align.bottom', '-', 'align.distH', 'align.distV', 'align.spaceH', 'align.spaceV'] },
  { label: 'View', items: ['view.zoomIn', 'view.zoomOut', 'view.fit', 'artboard.fitAll', 'view.actual', 'view.fitSelection', '-', 'artboard.new', 'artboard.duplicate', 'artboard.delete', 'artboard.options', 'artboard.fitToArtwork', 'artboard.prev', 'artboard.next', '-', 'view.rulers', 'view.grid', 'view.snap', 'view.guides', 'view.showGuides', 'view.lockGuides', 'view.centerGuides', 'view.clearGuides', '-', 'view.panels', 'view.theme', 'view.palette'] },
  { label: 'Help', items: ['help.shortcuts', 'help.about', 'help.website'] }
];

export const TOOLS = [
  { id: 'select', label: 'Selection' },
  { id: 'direct', label: 'Direct selection' },
  { id: 'artboard', label: 'Artboard' },
  { id: 'pen', label: 'Pen' },
  { id: 'pencil', label: 'Pencil' },
  { id: 'brush', label: 'Brush' },
  { id: 'rectangle', label: 'Rectangle' },
  { id: 'ellipse', label: 'Ellipse' },
  { id: 'polygon', label: 'Polygon' },
  { id: 'star', label: 'Star' },
  { id: 'line', label: 'Line' },
  { id: 'text', label: 'Text' },
  { id: 'shapebuilder', label: 'Shape Builder' },
  { id: 'scissors', label: 'Scissors' },
  { id: 'knife', label: 'Knife' },
  { id: 'eraser', label: 'Eraser' },
  { id: 'rotate', label: 'Rotate' },
  { id: 'reflect', label: 'Reflect' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'eyedropper', label: 'Eyedropper' },
  { id: 'hand', label: 'Hand' },
  { id: 'zoom', label: 'Zoom' }
];

let openMenu = null;
function closeMenus() {
  if (openMenu) { openMenu.classList.remove('open'); openMenu = null; }
}

function buildMenu(menu) {
  const dropdown = el('div', { class: 'menu-dropdown', role: 'menu' });
  const refresh = () => {
    dropdown.innerHTML = '';
    menu.items.forEach((id) => {
      if (id === '-') { dropdown.append(el('div', { class: 'menu-sep' })); return; }
      const c = commands[id];
      if (!c) return;
      const enabled = !c.enabled || c.enabled();
      const checked = c.checked && c.checked();
      dropdown.append(el('button', {
        class: `menu-item ${enabled ? '' : 'disabled'}`, role: 'menuitem', disabled: !enabled,
        onClick: (e) => { e.stopPropagation(); closeMenus(); run(id); }
      }, el('span', { class: 'menu-check' }, checked ? '✓' : ''), el('span', { class: 'menu-label' }, c.label), el('span', { class: 'menu-key' }, keyLabel(c.key))));
    });
  };
  const btn = el('button', { class: 'menu-title' }, menu.label);
  const wrap = el('div', { class: 'menu' }, btn, dropdown);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (openMenu === wrap) { closeMenus(); return; }
    closeMenus(); refresh(); wrap.classList.add('open'); openMenu = wrap;
  });
  btn.addEventListener('mouseenter', () => {
    if (openMenu && openMenu !== wrap) { closeMenus(); refresh(); wrap.classList.add('open'); openMenu = wrap; }
  });
  return wrap;
}

export function buildShell(root) {
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.menu')) closeMenus(); });

  // Top bar
  const logo = el('div', { class: 'brand', title: 'Codexus Vector' }, el('img', { src: './icon.png', alt: '', width: 28, height: 28 }), el('span', { class: 'brand-name' }, 'Codexus ', el('b', {}, 'Vector')));
  const menubar = el('nav', { class: 'menubar' }, ...MENUS.map(buildMenu));
  const docName = el('input', { class: 'doc-name', value: editor.doc.name, 'aria-label': 'Document name', spellcheck: 'false' });
  docName.addEventListener('change', () => { editor.doc.name = docName.value.trim() || 'Untitled'; history.commit('Rename document'); });
  const undoBtn = el('button', { class: 'icon-btn', title: `Undo (${keyLabel('Mod+Z')})`, html: icon('undo'), onClick: () => run('edit.undo') });
  const redoBtn = el('button', { class: 'icon-btn', title: `Redo (${keyLabel('Mod+Shift+Z')})`, html: icon('redo'), onClick: () => run('edit.redo') });
  const zoomLabel = el('button', { class: 'zoom-label hide-mobile', title: 'Fit artboard', onClick: () => run('view.fit') }, '100%');
  const themeBtn = el('button', { class: 'icon-btn hide-mobile', title: 'Toggle theme', html: icon('moon'), onClick: () => run('view.theme') });
  const paletteBtn = el('button', { class: 'icon-btn hide-mobile', title: `Command palette (${keyLabel('Mod+K')})`, html: icon('search'), onClick: () => run('view.palette') });
  const panelsBtn = el('button', { class: 'icon-btn', title: 'Panels', html: icon('panels'), onClick: () => { document.body.classList.toggle(window.innerWidth < 860 ? 'sheet-open' : 'panels-hidden'); editor.emit('layout'); } });
  const exportBtn = el('button', { class: 'btn btn-primary btn-export', onClick: () => run('file.export') }, el('span', { html: icon('export', 16) }), el('span', { class: 'hide-mobile' }, 'Export'));
  const mobileMenuBtn = el('button', { class: 'icon-btn show-mobile', title: 'Menu', html: icon('menu'), onClick: () => document.body.classList.toggle('menu-open') });
  const topbar = el('header', { id: 'topbar' }, mobileMenuBtn, logo, menubar, el('div', { class: 'spacer' }), docName, el('div', { class: 'spacer' }), undoBtn, redoBtn, zoomLabel, paletteBtn, themeBtn, panelsBtn, exportBtn);

  // Tool rail
  const rail = el('nav', { id: 'toolrail', 'aria-label': 'Tools' });
  TOOLS.forEach((t) => {
    const b = el('button', { class: 'tool-btn', 'data-tool': t.id, title: `${t.label} (${TOOL_KEYS[t.id]})`, 'aria-label': t.label, html: icon(t.id, 22), onClick: () => setTool(t.id) });
    rail.append(b);
  });
  const swatchBox = el('div', { class: 'rail-colors', title: 'Fill and stroke. Click to swap.' },
    el('div', { class: 'rail-fill' }), el('div', { class: 'rail-stroke' }));
  swatchBox.addEventListener('click', () => {
    const s = editor.settings; [s.fill, s.stroke] = [s.stroke, s.fill];
    if (!s.fill) s.fillType = 'none'; else if (s.fillType === 'none') s.fillType = 'solid';
    editor.emit('settings');
  });
  rail.append(el('div', { class: 'rail-sep' }), swatchBox);

  const options = el('div', { id: 'optionsbar' });
  const status = el('footer', { id: 'statusbar' });

  root.prepend(topbar, options);
  root.querySelector('#main').prepend(rail);
  root.append(status);

  const refreshRail = () => {
    rail.querySelectorAll('.tool-btn').forEach((b) => b.classList.toggle('active', b.dataset.tool === editor.toolName));
    const s = editor.settings;
    const f = swatchBox.querySelector('.rail-fill');
    f.style.background = s.fillType === 'none' || !s.fill ? 'var(--none-pattern)' : (s.fillType === 'solid' ? s.fill : `linear-gradient(${s.gradient.angle + 90}deg, ${s.gradient.from}, ${s.gradient.to})`);
    const st = swatchBox.querySelector('.rail-stroke');
    st.style.borderColor = s.stroke || 'transparent';
    st.classList.toggle('none', !s.stroke);
  };
  editor.on('tool', () => { refreshRail(); renderOptions(options); });
  editor.on('settings', () => { refreshRail(); renderOptions(options); themeBtn.innerHTML = icon(editor.settings.theme === 'dark' ? 'moon' : 'sun'); });
  editor.on('view', () => { zoomLabel.textContent = `${Math.round(editor.zoom * 100)}%`; });
  editor.on('history', () => { undoBtn.disabled = !history.canUndo(); redoBtn.disabled = !history.canRedo(); });
  editor.on('doc', () => { docName.value = editor.doc.name; document.title = `${editor.doc.name} · Codexus Vector`; });

  let cursor = null;
  const renderStatus = () => {
    const n = editor.selection.length;
    const { width, height } = editor.doc.artboard;
    status.innerHTML = '';
    status.append(
      el('span', {}, `${width} × ${height} px`),
      el('span', {}, cursor ? `X ${Math.round(cursor.x)}  Y ${Math.round(cursor.y)}` : ''),
      el('span', {}, n ? `${n} selected` : 'Nothing selected'),
      el('span', {}, `Layer: ${editor.activeLayer ? editor.activeLayer.name : ''}`),
      el('span', { class: 'spacer' }),
      el('span', { class: 'hide-mobile' }, hintFor(editor.toolName)),
      el('span', { class: 'status-platform' }, `Codexus Vector · ${platform.name}`)
    );
  };
  editor.on('selection', renderStatus);
  editor.on('tool', renderStatus);
  editor.on('doc', renderStatus);
  editor.on('layers', renderStatus);
  let raf = 0;
  editor.on('cursor', (p) => { cursor = p; if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderStatus(); }); });

  refreshRail();
  renderOptions(options);
  renderStatus();
}

function hintFor(tool) {
  return ({
    select: 'Drag to move. Shift adds to selection. Alt drag duplicates. Double click a group to enter it.',
    direct: 'Drag points or handles. Alt click converts a point. Double click a path to add a point.',
    pen: 'Click for corners, drag for curves. Click the first point to close. Enter finishes.',
    pencil: 'Draw freely. Finish near the start to close the shape.',
    brush: 'Pressure sensitive with a stylus. Width follows the stroke size.',
    rectangle: 'Drag to draw. Shift for a square, Alt from center. Click for exact size.',
    ellipse: 'Drag to draw. Shift for a circle, Alt from center. Click for exact size.',
    polygon: 'Drag from the center. Shift keeps it upright.',
    star: 'Drag from the center. Shift keeps it upright.',
    line: 'Drag to draw. Shift snaps to 45 degrees.',
    text: 'Click to type. Ctrl or Cmd plus Enter to finish.',
    artboard: 'Drag on the pasteboard to add an artboard. Drag one to move it, use the handles to resize, Delete removes it.',
    shapebuilder: 'Drag across regions to merge them. Alt drag to delete regions.',
    scissors: 'Click a path outline to cut it at that point.',
    knife: 'Drag fully across filled shapes to slice them.',
    eraser: 'Drag over filled shapes to erase. Set the size in the options bar.',
    rotate: 'Click to set the origin, drag to rotate. Shift snaps to 45 degrees, Alt copies. Alt click for exact values.',
    reflect: 'Click to set the origin, drag to reflect. Shift snaps to 45 degrees, Alt copies. Alt click for exact values.',
    gradient: 'Drag across selected objects to set the gradient direction. Alt drag for a radial gradient.',
    eyedropper: 'Click an object to copy its colors to the selection.',
    hand: 'Drag to pan. Hold Space with any tool to pan.',
    zoom: 'Click to zoom in, Alt click to zoom out, drag to zoom into an area.'
  })[tool] || '';
}

function num(label, value, onInput, attrs = {}) {
  const input = el('input', { type: 'number', value, ...attrs });
  input.addEventListener('input', () => onInput(+input.value));
  return el('label', { class: 'opt' }, el('span', {}, label), input);
}
function toggle(label, checked, onChange) {
  const input = el('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return el('label', { class: 'opt opt-check' }, input, el('span', {}, label));
}

function renderOptions(bar) {
  const s = editor.settings;
  const t = editor.toolName;
  bar.innerHTML = '';
  const title = TOOLS.find((x) => x.id === t);
  bar.append(el('span', { class: 'opt-title' }, title ? title.label : ''));
  const set = (k) => (v) => { s[k] = v; };
  if (['pen', 'pencil', 'brush', 'rectangle', 'ellipse', 'polygon', 'star', 'line'].includes(t)) {
    bar.append(num('Stroke', s.strokeWidth, (v) => { s.strokeWidth = Math.max(0, v); }, { min: 0, max: 500, step: 0.5 }));
  }
  if (t === 'rectangle') bar.append(num('Corner radius', s.cornerRadius, set('cornerRadius'), { min: 0, max: 1000 }));
  if (t === 'polygon') bar.append(num('Sides', s.sides, (v) => { s.sides = Math.max(3, Math.min(64, Math.round(v))); }, { min: 3, max: 64 }));
  if (t === 'star') {
    bar.append(num('Points', s.points, (v) => { s.points = Math.max(3, Math.min(64, Math.round(v))); }, { min: 3, max: 64 }));
    bar.append(num('Inner ratio %', Math.round(s.innerRatio * 100), (v) => { s.innerRatio = Math.max(5, Math.min(95, v)) / 100; }, { min: 5, max: 95 }));
  }
  if (t === 'pencil') bar.append(num('Smoothing %', s.smoothing, (v) => { s.smoothing = Math.max(0, Math.min(100, v)); }, { min: 0, max: 100 }));
  if (t === 'text') {
    bar.append(num('Size', s.fontSize, (v) => { s.fontSize = Math.max(1, v); }, { min: 1, max: 1000 }));
  }
  if (t === 'select' || t === 'direct') {
    bar.append(toggle('Smart guides', s.smartGuides, (v) => { s.smartGuides = v; }));
    bar.append(toggle('Snap to grid', s.snapToGrid, (v) => { s.snapToGrid = v; }));
    bar.append(num('Grid', s.gridSize, (v) => { s.gridSize = Math.max(2, v); editor.emit('view'); }, { min: 2, max: 500 }));
  }
  if (t === 'eraser') bar.append(num('Size', s.eraserSize, (v) => { s.eraserSize = Math.max(1, v); editor.emit('settings'); }, { min: 1, max: 1000 }));
  if (t === 'artboard') {
    bar.append(toggle('Move artwork with artboard', s.moveArtworkWithArtboard, (v) => { s.moveArtworkWithArtboard = v; }));
    bar.append(el('button', { class: 'btn btn-small', onClick: () => run('artboard.new') }, 'New artboard'));
    bar.append(el('button', { class: 'btn btn-small', onClick: () => run('artboard.options') }, 'Options'));
    bar.append(el('button', { class: 'btn btn-small', onClick: () => run('artboard.fitToArtwork') }, 'Fit to artwork'));
  }
  if (t === 'shapebuilder') bar.append(el('span', { class: 'muted' }, editor.selection.length > 1 ? 'Drag across regions to merge them. Alt drag deletes regions.' : 'Select two or more overlapping shapes first'));
  if (t === 'hand' || t === 'zoom') {
    bar.append(el('button', { class: 'btn btn-small', onClick: () => run('view.fit') }, 'Fit artboard'));
    bar.append(el('button', { class: 'btn btn-small', onClick: () => run('view.actual') }, '100%'));
  }
}
