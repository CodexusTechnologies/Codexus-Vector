// Command registry: every menu item, shortcut and command palette entry lives here.
import { editor, paper, sortByZ } from './editor.js';
import { history, newDocument, clearAutosave } from './document.js';
import { saveDocument, openDocument, exportSVGString, importSVGText, placeImage } from './io.js';
import { setTool, isTyping } from './input.js';
import { drawOverlay, renderUnder } from './render.js';
import { directTool } from '../tools/direct.js';
import { platform } from './platform.js';

export const commands = {};

export function register(id, def) { commands[id] = { id, ...def }; }
let lastRun = { id: null, time: 0 };
export function run(id, ...args) {
  const c = commands[id];
  // Guard against the same command arriving twice from a native menu and a key event.
  const now = performance.now();
  if (lastRun.id === id && now - lastRun.time < 90 && !args.length) return;
  lastRun = { id, time: now };
  if (!c) return console.warn('Unknown command', id);
  if (c.enabled && !c.enabled()) return;
  return c.run(...args);
}

const sel = () => editor.selection;
const hasSel = () => editor.selection.length > 0;
const has2 = () => editor.selection.length > 1;
const isPathLike = (it) => it instanceof paper.Path || it instanceof paper.CompoundPath;

function commitSel(label) { editor.pruneSelection(); history.commit(label); editor.emit('selection'); drawOverlay(); }

// File ------------------------------------------------------------------------------
register('file.new', { label: 'New document…', key: 'Mod+N', run: () => editor.emit('dialog', 'new') });
register('file.open', { label: 'Open…', key: 'Mod+O', run: () => openDocument() });
register('file.save', { label: 'Save', key: 'Mod+S', run: () => saveDocument() });
register('file.saveAs', { label: 'Save as…', key: 'Mod+Shift+S', run: () => saveDocument({ saveAs: true }) });
register('file.place', {
  label: 'Place image…', key: 'Mod+Shift+P', run: async () => {
    const { pickFile } = await import('./platform.js');
    const f = await pickFile('image/*,.svg');
    if (!f) return;
    if (f.name.toLowerCase().endsWith('.svg')) importSVGText(await f.text(), f.name); else placeImage(f);
  }
});
register('file.export', { label: 'Export…', key: 'Mod+E', run: () => editor.emit('dialog', 'export') });
register('file.setup', { label: 'Document setup…', key: 'Mod+Alt+P', run: () => editor.emit('dialog', 'setup') });
register('file.sample', { label: 'Open sample artwork', run: () => import('./sample.js').then((m) => m.loadSample()) });
register('file.reset', { label: 'Clear autosaved session', run: () => { clearAutosave(); newDocument(); editor.emit('toast', 'Started fresh'); } });

// Edit ------------------------------------------------------------------------------
register('edit.undo', { label: 'Undo', key: 'Mod+Z', enabled: () => history.canUndo(), run: () => history.undo() });
register('edit.redo', { label: 'Redo', key: 'Mod+Shift+Z', alt: 'Mod+Y', enabled: () => history.canRedo(), run: () => history.redo() });
register('edit.cut', { label: 'Cut', key: 'Mod+X', enabled: hasSel, run: () => { run('edit.copy'); run('edit.delete'); } });
register('edit.copy', {
  label: 'Copy', key: 'Mod+C', enabled: hasSel, run: () => {
    const items = sortByZ(sel());
    editor.clipboard = items.map((it) => it.exportJSON({ asString: false }));
    try {
      const svg = exportSVGString({ selectionOnly: true });
      navigator.clipboard && navigator.clipboard.writeText && navigator.clipboard.writeText(svg).catch(() => {});
    } catch { /* clipboard is optional */ }
    editor.emit('toast', `Copied ${items.length} object${items.length > 1 ? 's' : ''}`);
  }
});
register('edit.paste', {
  label: 'Paste', key: 'Mod+V', run: (inPlace = false) => {
    if (!editor.clipboard || !editor.clipboard.length) return;
    const layer = editor.drawingLayer();
    if (!layer) return;
    const items = editor.clipboard.map((j) => { const it = layer.importJSON(j); return it; });
    if (!inPlace) items.forEach((it) => it.translate(new paper.Point(16, 16)));
    editor.select(items);
    commitSel('Paste');
  }
});
register('edit.pasteInPlace', { label: 'Paste in place', key: 'Mod+Shift+V', run: () => run('edit.paste', true) });
register('edit.duplicate', {
  label: 'Duplicate', key: 'Mod+D', enabled: hasSel, run: () => {
    const copies = sortByZ(sel()).map((it) => { const c = it.clone(); c.insertAbove(it); c.translate(new paper.Point(16, 16)); return c; });
    editor.select(copies);
    commitSel('Duplicate');
  }
});
register('edit.delete', {
  label: 'Delete', key: 'Delete', alt: 'Backspace', enabled: hasSel, run: () => {
    if (editor.toolName === 'direct' && directTool.deleteSelectedPoints()) return;
    sel().forEach((it) => it.remove());
    editor.clearSelection();
    commitSel('Delete');
  }
});
register('edit.selectAll', {
  label: 'Select all', key: 'Mod+A', run: () => {
    if (editor.toolName !== 'select' && editor.toolName !== 'direct') setTool('select');
    editor.select(editor.activeLayer.children.filter((it) => editor.isEditable(it)));
  }
});
register('edit.selectAllLayers', { label: 'Select all on every layer', key: 'Mod+Alt+A', run: () => { setTool('select'); editor.select(editor.allTopLevelItems().filter((it) => editor.isEditable(it))); } });
register('edit.deselect', { label: 'Deselect', key: 'Mod+Shift+A', run: () => editor.clearSelection() });
register('edit.selectSameFill', {
  label: 'Select same fill color', enabled: () => editor.selection.length === 1, run: () => {
    const ref = sel()[0].fillColor;
    const css = ref ? ref.toCSS(true) : null;
    editor.select(editor.allTopLevelItems().filter((it) => editor.isEditable(it) && (it.fillColor ? it.fillColor.toCSS(true) : null) === css));
  }
});

// Object -----------------------------------------------------------------------------
register('object.group', {
  label: 'Group', key: 'Mod+G', enabled: has2, run: () => {
    const items = sortByZ(sel());
    const g = new paper.Group({ insert: false });
    g.insertAbove(items[items.length - 1]);
    g.addChildren(items);
    g.data.kind = 'Group';
    editor.select(g);
    commitSel('Group');
  }
});
register('object.ungroup', {
  label: 'Ungroup', key: 'Mod+Shift+G', enabled: () => sel().some((it) => it instanceof paper.Group), run: () => {
    const out = [];
    sel().forEach((g) => {
      if (!(g instanceof paper.Group)) { out.push(g); return; }
      if (g.clipped) { g.clipped = false; g.children.forEach((c) => (c.clipMask = false)); }
      const kids = g.removeChildren();
      g.parent.insertChildren(g.index + 1, kids);
      kids.forEach((k) => { if (g.opacity !== 1) k.opacity *= g.opacity; });
      g.remove();
      out.push(...kids);
    });
    editor.select(out);
    commitSel('Ungroup');
  }
});
register('object.clip', {
  label: 'Make clipping mask', key: 'Mod+7', enabled: has2, run: () => {
    const items = sortByZ(sel());
    const mask = items[items.length - 1];
    const g = new paper.Group({ insert: false });
    g.insertAbove(mask);
    g.addChildren(items);
    mask.sendToBack();
    g.clipped = true;
    g.data.kind = 'Clip group';
    editor.select(g);
    commitSel('Clipping mask');
  }
});
register('object.releaseClip', {
  label: 'Release clipping mask', key: 'Mod+Alt+7', enabled: () => sel().some((it) => it.clipped), run: () => {
    sel().forEach((g) => {
      if (!g.clipped) return;
      g.clipped = false;
      const m = g.firstChild;
      if (m) { m.clipMask = false; m.strokeColor = m.strokeColor || '#9ca3af'; }
    });
    commitSel('Release clipping mask');
  }
});
register('object.lock', { label: 'Lock selection', key: 'Mod+2', enabled: hasSel, run: () => { sel().forEach((it) => (it.locked = true)); editor.clearSelection(); commitSel('Lock'); editor.emit('layers'); } });
register('object.unlockAll', { label: 'Unlock all', key: 'Mod+Alt+2', run: () => { editor.userLayers().forEach((l) => l.getItems({ match: (i) => i.locked }).forEach((i) => (i.locked = false))); commitSel('Unlock all'); editor.emit('layers'); } });
register('object.hide', { label: 'Hide selection', key: 'Mod+3', enabled: hasSel, run: () => { sel().forEach((it) => (it.visible = false)); editor.clearSelection(); commitSel('Hide'); editor.emit('layers'); } });
register('object.showAll', { label: 'Show all', key: 'Mod+Alt+3', run: () => { editor.userLayers().forEach((l) => l.getItems({ match: (i) => !i.visible }).forEach((i) => (i.visible = true))); commitSel('Show all'); editor.emit('layers'); } });

function transformSel(fn, label) {
  if (!hasSel()) return;
  const c = editor.selectionBounds().center;
  sel().forEach((it) => fn(it, c));
  commitSel(label);
}
register('object.flipH', { label: 'Flip horizontal', key: 'Shift+H', enabled: hasSel, run: () => transformSel((it, c) => it.scale(-1, 1, c), 'Flip horizontal') });
register('object.flipV', { label: 'Flip vertical', key: 'Shift+V', enabled: hasSel, run: () => transformSel((it, c) => it.scale(1, -1, c), 'Flip vertical') });
register('object.rotateCW', { label: 'Rotate 90° clockwise', key: 'Mod+Shift+R', enabled: hasSel, run: () => transformSel((it, c) => it.rotate(90, c), 'Rotate') });
register('object.rotateCCW', { label: 'Rotate 90° counterclockwise', enabled: hasSel, run: () => transformSel((it, c) => it.rotate(-90, c), 'Rotate') });

// Arrange
register('arrange.front', { label: 'Bring to front', key: 'Mod+Shift+]', enabled: hasSel, run: () => { sortByZ(sel()).forEach((it) => it.bringToFront()); commitSel('Bring to front'); editor.emit('layers'); } });
register('arrange.forward', { label: 'Bring forward', key: 'Mod+]', enabled: hasSel, run: () => { sortByZ(sel()).reverse().forEach((it) => { const n = it.nextSibling; if (n && !sel().includes(n)) it.insertAbove(n); }); commitSel('Bring forward'); editor.emit('layers'); } });
register('arrange.backward', { label: 'Send backward', key: 'Mod+[', enabled: hasSel, run: () => { sortByZ(sel()).forEach((it) => { const p = it.previousSibling; if (p && !sel().includes(p)) it.insertBelow(p); }); commitSel('Send backward'); editor.emit('layers'); } });
register('arrange.back', { label: 'Send to back', key: 'Mod+Shift+[', enabled: hasSel, run: () => { sortByZ(sel()).reverse().forEach((it) => it.sendToBack()); commitSel('Send to back'); editor.emit('layers'); } });

// Path and boolean operations ----------------------------------------------------------
function pathItems() { return sortByZ(sel().filter(isPathLike)); }
function booleanOp(op, label) {
  const items = pathItems();
  if (items.length < 2) { editor.emit('toast', 'Select two or more shapes'); return; }
  let result;
  if (op === 'subtract') {
    result = items[0];
    for (let i = 1; i < items.length; i++) result = result.subtract(items[i], { insert: false });
  } else {
    result = items[0];
    for (let i = 1; i < items.length; i++) result = result[op](items[i], { insert: false });
  }
  const top = items[items.length - 1];
  result.insertAbove(top);
  if (op !== 'subtract') result.style = (op === 'unite' ? items[0] : top).style;
  result.data.kind = label;
  items.forEach((it) => it.remove());
  editor.select(result);
  commitSel(label);
}
register('path.unite', { label: 'Unite shapes', key: 'Mod+Alt+U', enabled: has2, run: () => booleanOp('unite', 'Unite') });
register('path.subtract', { label: 'Subtract front shapes', key: 'Mod+Alt+S', enabled: has2, run: () => booleanOp('subtract', 'Subtract') });
register('path.intersect', { label: 'Intersect shapes', key: 'Mod+Alt+I', enabled: has2, run: () => booleanOp('intersect', 'Intersect') });
register('path.exclude', { label: 'Exclude overlap', key: 'Mod+Alt+X', enabled: has2, run: () => booleanOp('exclude', 'Exclude') });
register('path.divide', {
  label: 'Divide shapes', enabled: has2, run: () => {
    const items = pathItems();
    if (items.length < 2) return;
    let pieces = [items[0]];
    for (let i = 1; i < items.length; i++) {
      const cutter = items[i];
      const next = [];
      pieces.forEach((p) => {
        const inside = p.intersect(cutter, { insert: false });
        const outside = p.subtract(cutter, { insert: false });
        [inside, outside].forEach((r) => { if (r && !r.isEmpty()) { r.style = p.style; next.push(r); } });
      });
      const rest = cutter.subtract(items[0], { insert: false });
      if (rest && !rest.isEmpty()) { rest.style = cutter.style; next.push(rest); }
      pieces = next;
    }
    const top = items[items.length - 1];
    const g = new paper.Group({ insert: false });
    g.insertAbove(top);
    g.addChildren(pieces);
    g.data.kind = 'Divided shapes';
    items.forEach((it) => it.remove());
    editor.select(g);
    commitSel('Divide');
  }
});
register('path.compound', {
  label: 'Make compound path', key: 'Mod+8', enabled: has2, run: () => {
    const items = pathItems();
    const cp = new paper.CompoundPath({ insert: false });
    cp.insertAbove(items[items.length - 1]);
    const style = items[0].style;
    items.forEach((p) => cp.addChildren(p instanceof paper.CompoundPath ? p.removeChildren() : [p]));
    items.forEach((p) => { if (p instanceof paper.CompoundPath) p.remove(); });
    cp.style = style;
    cp.data.kind = 'Compound path';
    editor.select(cp);
    commitSel('Compound path');
  }
});
register('path.releaseCompound', {
  label: 'Release compound path', key: 'Mod+Alt+8', enabled: () => sel().some((it) => it instanceof paper.CompoundPath), run: () => {
    const out = [];
    sel().forEach((cp) => {
      if (!(cp instanceof paper.CompoundPath)) return out.push(cp);
      const style = cp.style;
      const kids = cp.removeChildren();
      cp.parent.insertChildren(cp.index + 1, kids);
      kids.forEach((k) => { k.style = style; });
      cp.remove();
      out.push(...kids);
    });
    editor.select(out);
    commitSel('Release compound path');
  }
});
function eachPath(fn, label) {
  const paths = [];
  sel().forEach((it) => {
    if (it instanceof paper.Path) paths.push(it);
    else if (it.getItems) paths.push(...it.getItems({ class: paper.Path }));
  });
  if (!paths.length) { editor.emit('toast', 'Select a path first'); return; }
  paths.forEach(fn);
  commitSel(label);
}
register('path.simplify', { label: 'Simplify path', enabled: hasSel, run: () => eachPath((p) => p.simplify(2.5), 'Simplify') });
register('path.smooth', { label: 'Smooth path', enabled: hasSel, run: () => eachPath((p) => p.smooth({ type: 'continuous' }), 'Smooth') });
register('path.flatten', { label: 'Flatten curves', enabled: hasSel, run: () => eachPath((p) => p.flatten(1.5), 'Flatten') });
register('path.reverse', { label: 'Reverse path direction', enabled: hasSel, run: () => eachPath((p) => p.reverse(), 'Reverse') });
register('path.close', { label: 'Close path', enabled: hasSel, run: () => eachPath((p) => { p.closed = true; }, 'Close path') });
register('path.join', {
  label: 'Join paths', key: 'Mod+J', enabled: has2, run: () => {
    const paths = sortByZ(sel().filter((p) => p instanceof paper.Path && !p.closed));
    if (paths.length < 2) { editor.emit('toast', 'Select two open paths'); return; }
    const base = paths[0];
    for (let i = 1; i < paths.length; i++) base.join(paths[i], 4);
    editor.select(base);
    commitSel('Join');
  }
});
register('path.outline', {
  label: 'Outline stroke', enabled: hasSel, run: () => {
    const out = [];
    sel().forEach((it) => {
      if (!(it instanceof paper.Path) || !it.strokeColor || !it.strokeWidth) return out.push(it);
      const w = it.strokeWidth / 2;
      const flat = it.clone({ insert: false });
      flat.flatten(Math.max(0.5, w / 4));
      const left = [], right = [];
      const n = flat.segments.length;
      flat.segments.forEach((s, i) => {
        const off = flat.getOffsetOf(s.point);
        const normal = flat.getNormalAt(Math.min(flat.length, Math.max(0, off))) || new paper.Point(0, 1);
        left.push(s.point.add(normal.multiply(w)));
        right.unshift(s.point.subtract(normal.multiply(w)));
      });
      let shape;
      if (it.closed) {
        const outer = new paper.Path({ segments: left, closed: true, insert: false });
        const inner = new paper.Path({ segments: right, closed: true, insert: false });
        shape = outer.exclude(inner, { insert: false });
      } else {
        shape = new paper.Path({ segments: [...left, ...right], closed: true, insert: false });
      }
      shape.fillColor = it.strokeColor;
      shape.strokeColor = null;
      shape.data.kind = 'Outlined stroke';
      shape.insertAbove(it);
      if (it.fillColor) { it.strokeColor = null; out.push(it); } else it.remove();
      out.push(shape);
      if (n < 2) shape.remove();
    });
    editor.select(out.filter((o) => o.isInserted()));
    commitSel('Outline stroke');
  }
});

// Align and distribute -----------------------------------------------------------------
function alignBounds() {
  if (editor.selection.length === 1) return new paper.Rectangle(0, 0, editor.doc.artboard.width, editor.doc.artboard.height);
  return editor.selectionBounds();
}
function align(mode) {
  if (!hasSel()) return;
  const t = alignBounds();
  sel().forEach((it) => {
    const b = it.bounds;
    let dx = 0, dy = 0;
    if (mode === 'left') dx = t.left - b.left;
    if (mode === 'hcenter') dx = t.center.x - b.center.x;
    if (mode === 'right') dx = t.right - b.right;
    if (mode === 'top') dy = t.top - b.top;
    if (mode === 'vcenter') dy = t.center.y - b.center.y;
    if (mode === 'bottom') dy = t.bottom - b.bottom;
    it.translate(new paper.Point(dx, dy));
  });
  commitSel('Align');
}
function distribute(axis) {
  const items = [...sel()];
  if (items.length < 3) { editor.emit('toast', 'Select three or more objects to distribute'); return; }
  const key = axis === 'h' ? 'x' : 'y';
  items.sort((a, b) => a.bounds.center[key] - b.bounds.center[key]);
  const first = items[0].bounds.center[key], last = items[items.length - 1].bounds.center[key];
  const step = (last - first) / (items.length - 1);
  items.forEach((it, i) => {
    const d = first + step * i - it.bounds.center[key];
    it.translate(axis === 'h' ? new paper.Point(d, 0) : new paper.Point(0, d));
  });
  commitSel('Distribute');
}
function distributeSpacing(axis) {
  const items = [...sel()];
  if (items.length < 3) { editor.emit('toast', 'Select three or more objects to distribute'); return; }
  const [lo, hi, size] = axis === 'h' ? ['left', 'right', 'width'] : ['top', 'bottom', 'height'];
  items.sort((a, b) => a.bounds[lo] - b.bounds[lo]);
  const total = items.reduce((s, it) => s + it.bounds[size], 0);
  const span = items[items.length - 1].bounds[hi] - items[0].bounds[lo];
  const gap = (span - total) / (items.length - 1);
  let cursor = items[0].bounds[lo];
  items.forEach((it) => {
    const d = cursor - it.bounds[lo];
    it.translate(axis === 'h' ? new paper.Point(d, 0) : new paper.Point(0, d));
    cursor += it.bounds[size] + gap;
  });
  commitSel('Distribute spacing');
}
['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'].forEach((m) => register(`align.${m}`, { label: `Align ${({ left: 'left', hcenter: 'horizontal centers', right: 'right', top: 'top', vcenter: 'vertical centers', bottom: 'bottom' })[m]}`, enabled: hasSel, run: () => align(m) }));
register('align.distH', { label: 'Distribute horizontal centers', run: () => distribute('h') });
register('align.distV', { label: 'Distribute vertical centers', run: () => distribute('v') });
register('align.spaceH', { label: 'Distribute horizontal spacing', run: () => distributeSpacing('h') });
register('align.spaceV', { label: 'Distribute vertical spacing', run: () => distributeSpacing('v') });

// Layers ---------------------------------------------------------------------------
register('layer.new', { label: 'New layer', key: 'Mod+Shift+N', run: () => { editor.newLayer(); history.commit('New layer'); } });
register('layer.delete', {
  label: 'Delete layer', run: () => {
    const layers = editor.userLayers();
    if (layers.length < 2) { editor.emit('toast', 'A document needs at least one layer'); return; }
    const l = editor.activeLayer;
    const i = layers.indexOf(l);
    l.remove();
    editor.userLayers()[Math.max(0, i - 1)].activate();
    editor.pruneSelection();
    history.commit('Delete layer');
    editor.emit('layers'); editor.emit('selection');
  }
});
register('layer.moveSelection', {
  label: 'Move selection to active layer', enabled: hasSel, run: () => {
    const layer = editor.activeLayer;
    sortByZ(sel()).forEach((it) => layer.addChild(it));
    commitSel('Move to layer');
    editor.emit('layers');
  }
});

// View -----------------------------------------------------------------------------
register('view.zoomIn', { label: 'Zoom in', key: 'Mod+=', alt: 'Mod++', run: () => editor.zoomBy(1.25) });
register('view.zoomOut', { label: 'Zoom out', key: 'Mod+-', run: () => editor.zoomBy(0.8) });
register('view.fit', { label: 'Fit artboard in window', key: 'Mod+0', run: () => editor.fitArtboard() });
register('view.actual', { label: 'Actual size', key: 'Mod+1', run: () => editor.zoomToActual() });
register('view.fitSelection', {
  label: 'Zoom to selection', key: 'Mod+Alt+0', enabled: hasSel, run: () => {
    const b = editor.selectionBounds();
    const vs = editor.view.viewSize;
    editor.view.zoom = Math.min(64, Math.min((vs.width - 120) / (b.width || 1), (vs.height - 120) / (b.height || 1)));
    editor.view.center = b.center;
    editor.viewChanged();
  }
});
register('view.grid', { label: 'Show grid', key: "Mod+'", checked: () => editor.settings.showGrid, run: () => { editor.settings.showGrid = !editor.settings.showGrid; renderUnder(); editor.emit('settings'); } });
register('view.snap', { label: 'Snap to grid', key: "Mod+Shift+'", checked: () => editor.settings.snapToGrid, run: () => { editor.settings.snapToGrid = !editor.settings.snapToGrid; editor.emit('settings'); } });
register('view.guides', { label: 'Smart guides', key: 'Mod+U', checked: () => editor.settings.smartGuides, run: () => { editor.settings.smartGuides = !editor.settings.smartGuides; editor.emit('settings'); } });
register('view.rulers', { label: 'Show rulers', key: 'Mod+R', checked: () => editor.settings.rulers, run: () => { editor.settings.rulers = !editor.settings.rulers; editor.emit('settings'); editor.emit('layout'); } });
register('view.theme', { label: 'Toggle light and dark theme', run: () => { editor.settings.theme = editor.settings.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = editor.settings.theme; renderUnder(); editor.emit('settings'); } });
register('view.panels', { label: 'Show or hide panels', key: 'Tab', run: () => { document.body.classList.toggle('panels-hidden'); editor.emit('layout'); } });
register('view.palette', { label: 'Command palette', key: 'Mod+K', run: () => editor.emit('dialog', 'palette') });

// Help -----------------------------------------------------------------------------
register('help.shortcuts', { label: 'Keyboard shortcuts', key: 'Mod+/', run: () => editor.emit('dialog', 'shortcuts') });
register('help.about', { label: 'About Codexus Vector', run: () => editor.emit('dialog', 'about') });
register('help.website', { label: 'Codexus Vector on GitHub', run: () => window.open('https://github.com/CodexusTechnologies/Codexus-Vector', '_blank') });

// Tools ---------------------------------------------------------------------------
export const TOOL_KEYS = {
  select: 'V', direct: 'A', pen: 'P', pencil: 'N', brush: 'B', rectangle: 'M', ellipse: 'L',
  polygon: 'Y', star: 'S', line: '\\', text: 'T', eyedropper: 'I', hand: 'H', zoom: 'Z'
};
Object.entries(TOOL_KEYS).forEach(([tool, key]) => {
  const names = { select: 'Selection', direct: 'Direct Selection', eyedropper: 'Eyedropper' };
  register(`tool.${tool}`, { label: `${names[tool] || tool[0].toUpperCase() + tool.slice(1)} tool`, key, run: () => setTool(tool) });
});

// Shortcut handling -------------------------------------------------------------------
export function keyLabel(key) {
  if (!key) return '';
  const mac = platform.isMac;
  return key.split('+').map((k) => {
    if (k === 'Mod') return mac ? '⌘' : 'Ctrl';
    if (k === 'Shift') return mac ? '⇧' : 'Shift';
    if (k === 'Alt') return mac ? '⌥' : 'Alt';
    return k;
  }).join(mac ? '' : '+').replace(/\+\+$/, '+Plus');
}

function matches(e, key) {
  if (!key) return false;
  const parts = key.split('+');
  let main = parts[parts.length - 1];
  if (main === '' && key.endsWith('++')) main = '+';
  const mods = new Set(parts.slice(0, -1));
  const mod = e.ctrlKey || e.metaKey;
  if (mods.has('Mod') !== mod) return false;
  if (mods.has('Alt') !== e.altKey) return false;
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  const shiftSensitive = !['+', '[', ']', "'", '/', '\\', '='].includes(main) || mods.has('Shift');
  if (shiftSensitive && mods.has('Shift') !== e.shiftKey) return false;
  const codeMap = { '[': 'BracketLeft', ']': 'BracketRight', "'": 'Quote', '/': 'Slash', '\\': 'Backslash', '=': 'Equal', '-': 'Minus' };
  if (codeMap[main]) return e.code === codeMap[main];
  if (/^[0-9]$/.test(main)) return e.code === `Digit${main}`;
  if (main.length === 1 && /[A-Z]/.test(main)) return e.code === `Key${main}`;
  return k === main || e.key === main;
}

export function initShortcuts() {
  window.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    if (document.querySelector('.modal-backdrop')) return;
    const tool = editor.tools[editor.toolName];
    if (tool && tool.key && tool.key(e)) { e.preventDefault(); return; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && !e.ctrlKey && !e.metaKey) {
      const step = e.shiftKey ? 10 : 1;
      const [dx, dy] = arrows[e.key];
      e.preventDefault();
      if (editor.toolName === 'direct' && directTool.nudge(dx * step, dy * step)) return;
      if (!hasSel()) return;
      sel().forEach((it) => it.translate(new paper.Point(dx * step, dy * step)));
      commitSel('Nudge');
      return;
    }
    if (e.key === 'Escape') { editor.clearSelection(); return; }
    for (const c of Object.values(commands)) {
      if (matches(e, c.key) || matches(e, c.alt)) {
        if (c.key === 'Tab' && e.key !== 'Tab') continue;
        e.preventDefault();
        run(c.id);
        return;
      }
    }
  });
}
