// Document model: serialization, history (undo and redo), autosave and samples.
import { editor, paper } from './editor.js';

export const FILE_FORMAT = 'codexus-vector';
export const FILE_VERSION = 2;
const AUTOSAVE_KEY = 'codexus-vector:autosave';

export function serialize() {
  const layers = editor.userLayers().map((l) => l.exportJSON({ asString: false }));
  const active = editor.userLayers().indexOf(editor.project.activeLayer);
  return {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    name: editor.doc.name,
    artboards: editor.doc.artboards.map((a) => ({ ...a })),
    activeArtboard: editor.doc.activeArtboard,
    guides: editor.doc.guides.map((g) => ({ ...g })),
    swatches: [...editor.doc.swatches],
    activeLayer: active,
    layers
  };
}

export function deserialize(data, { keepView = false } = {}) {
  if (!data || data.format !== FILE_FORMAT) throw new Error('This file is not a Codexus Vector document.');
  editor.selection = [];
  editor.userLayers().forEach((l) => l.remove());
  editor.doc.name = data.name || editor.doc.name;
  editor.enteredGroup = null;
  // Version 1 files had a single artboard at the origin.
  const boards = Array.isArray(data.artboards) && data.artboards.length
    ? data.artboards
    : [{ name: 'Artboard 1', x: 0, y: 0, width: 1200, height: 800, background: '#ffffff', transparent: false, ...(data.artboard || {}) }];
  editor.doc.artboards = boards.map((a, i) => ({ name: a.name || `Artboard ${i + 1}`, x: a.x || 0, y: a.y || 0, width: a.width || 800, height: a.height || 600, background: a.background || '#ffffff', transparent: !!a.transparent }));
  editor.doc.activeArtboard = Math.min(Math.max(0, data.activeArtboard || 0), editor.doc.artboards.length - 1);
  editor.doc.guides = Array.isArray(data.guides) ? data.guides.map((g) => ({ ...g })) : [];
  if (Array.isArray(data.swatches) && data.swatches.length) editor.doc.swatches = [...data.swatches];
  const created = [];
  (data.layers || []).forEach((json, i) => {
    const layer = new paper.Layer({ insert: false });
    layer.importJSON(json);
    if (layer.data.color) layer.selectedColor = layer.data.color;
    editor.project.insertLayer(i, layer);
    created.push(layer);
  });
  if (!created.length) {
    const l = new paper.Layer({ insert: false, name: 'Layer 1' });
    editor.project.insertLayer(0, l);
    created.push(l);
  }
  editor.overlay.bringToFront();
  const idx = Math.min(Math.max(0, data.activeLayer ?? created.length - 1), created.length - 1);
  created[idx].activate();
  editor.project.deselectAll();
  editor.emit('selection');
  editor.emit('layers');
  editor.emit('doc');
  editor.emit('artboards');
  editor.emit('effects');
  if (!keepView) editor.fitArtboard();
  else editor.viewChanged();
}

// History --------------------------------------------------------------------
export const history = {
  stack: [],
  index: -1,
  limit: 150,
  reset() {
    this.stack = [JSON.stringify(serialize())];
    this.index = 0;
    editor.emit('history');
  },
  commit(label = 'Edit') {
    const snap = JSON.stringify(serialize());
    if (snap === this.stack[this.index]) return;
    this.stack = this.stack.slice(0, this.index + 1);
    this.stack.push(snap);
    this.labels = this.labels || [];
    this.labels[this.stack.length - 1] = label;
    if (this.stack.length > this.limit) { this.stack.shift(); this.labels.shift(); }
    this.index = this.stack.length - 1;
    editor.changed(label);
    editor.emit('history');
    scheduleAutosave();
  },
  // Throw away uncommitted changes (used when a touch gesture interrupts a tool).
  revert() {
    if (this.index < 0) return;
    deserialize(JSON.parse(this.stack[this.index]), { keepView: true });
  },
  canUndo() { return this.index > 0; },
  canRedo() { return this.index < this.stack.length - 1; },
  undo() {
    if (!this.canUndo()) return;
    this.index--;
    deserialize(JSON.parse(this.stack[this.index]), { keepView: true });
    editor.changed('Undo');
    editor.emit('history');
    scheduleAutosave();
  },
  redo() {
    if (!this.canRedo()) return;
    this.index++;
    deserialize(JSON.parse(this.stack[this.index]), { keepView: true });
    editor.changed('Redo');
    editor.emit('history');
    scheduleAutosave();
  }
};

// Autosave -------------------------------------------------------------------
let autosaveTimer = null;
export function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(serialize())); } catch { /* storage full or blocked */ }
  }, 600);
}
export function loadAutosave() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
export function clearAutosave() {
  try { localStorage.removeItem(AUTOSAVE_KEY); } catch { /* ignore */ }
}

export const DEFAULT_SWATCHES = [
  '#ffa72a', '#ff7a1a', '#1f2236', '#020181', '#3d8bff', '#22d3ee',
  '#ffffff', '#e5e7eb', '#9ca3af', '#4b5563', '#111827', '#000000',
  '#ef4444', '#f97316', '#facc15', '#22c55e', '#14b8a6', '#0ea5e9',
  '#6366f1', '#a855f7', '#ec4899', '#f43f5e', '#84cc16', '#b45309'
];

export const PRESETS = [
  { name: 'Social post', width: 1080, height: 1080 },
  { name: 'Story', width: 1080, height: 1920 },
  { name: 'Full HD', width: 1920, height: 1080 },
  { name: 'Web banner', width: 1200, height: 628 },
  { name: 'A4 portrait', width: 794, height: 1123 },
  { name: 'A4 landscape', width: 1123, height: 794 },
  { name: 'US Letter', width: 816, height: 1056 },
  { name: 'Business card', width: 1050, height: 600 },
  { name: 'App icon', width: 1024, height: 1024 },
  { name: 'Mobile screen', width: 390, height: 844 },
  { name: 'Poster 18 x 24 in', width: 1728, height: 2304 },
  { name: 'Logo canvas', width: 800, height: 800 }
];

export function newDocument({ name = 'Untitled', width = 1200, height = 800, background = '#ffffff', transparent = false } = {}) {
  deserialize({
    format: FILE_FORMAT,
    version: FILE_VERSION,
    name,
    artboards: [{ name: 'Artboard 1', x: 0, y: 0, width, height, background, transparent }],
    activeArtboard: 0,
    guides: [],
    swatches: editor.doc.swatches.length ? editor.doc.swatches : DEFAULT_SWATCHES,
    layers: [],
    activeLayer: 0
  });
  editor.userLayers()[0].name = 'Layer 1';
  editor.userLayers()[0].data.color = '#ffa72a';
  editor.dirty = false;
  editor.fileHandle = null;
  history.reset();
  scheduleAutosave();
  editor.emit('doc');
}
