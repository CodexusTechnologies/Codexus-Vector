// Codexus Vector: central editor state.
// Every module talks to the document through this object.
import paper from 'paper/dist/paper-core';

const listeners = new Map();

export const ACCENT = '#ffa72a';
export const GUIDE = '#ff3da6';

export const editor = {
  paper,
  project: null,
  view: null,
  overlay: null,
  stage: null,
  canvas: null,
  selection: [],
  toolName: 'select',
  tools: {},
  doc: {
    name: 'Untitled',
    artboards: [{ name: 'Artboard 1', x: 0, y: 0, width: 1200, height: 800, background: '#ffffff', transparent: false }],
    activeArtboard: 0,
    guides: [],
    swatches: [],
    get artboard() { return this.artboards[Math.min(this.activeArtboard, this.artboards.length - 1)] || this.artboards[0]; }
  },
  enteredGroup: null,
  settings: {
    fill: '#ffa72a',
    stroke: '#1f2236',
    strokeWidth: 2,
    fillType: 'solid',
    gradient: { from: '#ffa72a', to: '#ff3d71', angle: 0 },
    cornerRadius: 0,
    sides: 6,
    points: 5,
    innerRatio: 0.5,
    smoothing: 50,
    eraserSize: 30,
    fontFamily: 'Inter',
    fontSize: 48,
    fontWeight: '700',
    showGrid: false,
    showGuides: true,
    lockGuides: false,
    moveArtworkWithArtboard: true,
    snapToGrid: false,
    smartGuides: true,
    gridSize: 20,
    rulers: true,
    theme: 'dark'
  },
  clipboard: null,
  dirty: false,

  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt).delete(fn);
  },
  emit(evt, payload) {
    (listeners.get(evt) || []).forEach((fn) => {
      try { fn(payload); } catch (err) { console.error(err); }
    });
  },

  setup(canvas, stage) {
    this.canvas = canvas;
    this.stage = stage;
    paper.setup(canvas);
    paper.settings.insertItems = true;
    paper.settings.handleSize = 7;
    this.project = paper.project;
    this.view = paper.view;
    this.view.autoUpdate = true;
    this.createOverlay();
    this.newLayer('Layer 1');
  },

  createOverlay() {
    const current = this.project.activeLayer;
    this.overlay = new paper.Layer({ name: '__overlay' });
    this.overlay.data.system = true;
    this.overlay.locked = true;
    if (current && current !== this.overlay) current.activate();
  },

  // Layers ----------------------------------------------------------------
  userLayers() {
    return this.project.layers.filter((l) => !l.data.system);
  },
  get activeLayer() {
    const l = this.project.activeLayer;
    if (l && !l.data.system) return l;
    const user = this.userLayers();
    if (user.length) { user[user.length - 1].activate(); return user[user.length - 1]; }
    return this.newLayer('Layer 1');
  },
  newLayer(name) {
    const layer = new paper.Layer({ insert: false });
    layer.name = name || `Layer ${this.userLayers().length + 1}`;
    const colors = ['#ffa72a', '#3d8bff', '#22c55e', '#ff3da6', '#a855f7', '#14b8a6'];
    layer.data.color = colors[this.userLayers().length % colors.length];
    layer.selectedColor = layer.data.color;
    const active = this.project.activeLayer;
    if (active && !active.data.system) layer.insertAbove(active);
    else this.project.insertLayer(this.userLayers().length, layer);
    this.overlay && this.overlay.bringToFront();
    layer.activate();
    this.emit('layers');
    return layer;
  },
  // Make sure the active layer can receive new artwork.
  drawingLayer() {
    const layer = this.activeLayer;
    if (layer.locked || !layer.visible) {
      this.emit('toast', `${layer.name} is ${layer.locked ? 'locked' : 'hidden'}. Unlock or show it to draw.`);
      return null;
    }
    return layer;
  },

  // Selection -------------------------------------------------------------
  select(items, { add = false } = {}) {
    const list = (Array.isArray(items) ? items : [items]).filter(Boolean);
    if (add) {
      list.forEach((it) => {
        const i = this.selection.indexOf(it);
        if (i >= 0) this.selection.splice(i, 1); else this.selection.push(it);
      });
    } else {
      this.selection = list;
    }
    this.syncPaperSelection();
    this.emit('selection');
  },
  clearSelection() {
    if (!this.selection.length) return;
    this.selection = [];
    this.syncPaperSelection();
    this.emit('selection');
  },
  pruneSelection() {
    this.selection = this.selection.filter((it) => it.parent && it.isInserted());
  },
  syncPaperSelection() {
    this.project.deselectAll();
    if (this.toolName === 'direct') {
      this.selection.forEach((it) => {
        if (it instanceof paper.Path || it instanceof paper.CompoundPath) it.selected = true;
      });
    }
  },
  selectionBounds() {
    let b = null;
    this.selection.forEach((it) => {
      if (!it.isInserted()) return;
      b = b ? b.unite(it.bounds) : it.bounds.clone();
    });
    return b;
  },
  isEditable(item) {
    let it = item;
    while (it) {
      if (it.data && it.data.system) return false;
      if (it.locked || !it.visible) return false;
      it = it.parent;
    }
    return true;
  },
  // Climb to the direct child of a layer.
  topLevel(item) {
    let it = item;
    while (it && it.parent && !(it.parent instanceof paper.Layer)) it = it.parent;
    return it;
  },
  allTopLevelItems() {
    const out = [];
    this.userLayers().forEach((l) => {
      if (!l.visible) return;
      l.children.forEach((c) => out.push(c));
    });
    return out;
  },

  // View ------------------------------------------------------------------
  get zoom() { return this.view.zoom; },
  setZoom(z, anchorView) {
    const view = this.view;
    this.viewTouched = true;
    const zoom = Math.min(64, Math.max(0.02, z));
    const anchor = anchorView || new paper.Point(view.viewSize.width / 2, view.viewSize.height / 2);
    const before = view.viewToProject(anchor);
    view.zoom = zoom;
    const after = view.viewToProject(anchor);
    view.center = view.center.add(before.subtract(after));
    this.viewChanged();
  },
  zoomBy(f, anchorView) { this.setZoom(this.view.zoom * f, anchorView); },
  panBy(dxView, dyView) {
    this.viewTouched = true;
    this.view.center = this.view.center.subtract(new paper.Point(dxView, dyView).divide(this.view.zoom));
    this.viewChanged();
  },
  artboardRect(ab = this.doc.artboard) {
    return new paper.Rectangle(ab.x || 0, ab.y || 0, ab.width, ab.height);
  },
  artboardAt(point) {
    for (let i = this.doc.artboards.length - 1; i >= 0; i--) {
      if (this.artboardRect(this.doc.artboards[i]).contains(point)) return i;
    }
    return -1;
  },
  setActiveArtboard(i) {
    if (i < 0 || i >= this.doc.artboards.length || i === this.doc.activeArtboard) return;
    this.doc.activeArtboard = i;
    this.emit('doc');
    this.emit('artboards');
  },
  fitRect(rect, padding = (window.innerWidth < 600 ? 20 : 64)) {
    const vs = this.view.viewSize;
    if (!vs.width || !vs.height || !rect) return;
    const z = Math.min((vs.width - padding * 2) / (rect.width || 1), (vs.height - padding * 2) / (rect.height || 1));
    this.view.zoom = Math.max(0.02, Math.min(64, z));
    this.view.center = rect.center;
    this.viewChanged();
  },
  fitArtboard(padding) {
    if (!this.view.viewSize.width) return;
    this.viewTouched = false;
    this.fitRect(this.artboardRect(), padding);
  },
  fitAllArtboards() {
    const r = this.doc.artboards.reduce((acc, ab) => (acc ? acc.unite(this.artboardRect(ab)) : this.artboardRect(ab)), null);
    this.fitRect(r);
  },
  zoomToActual() { this.setZoom(1); },
  viewChanged() { this.emit('view'); },

  changed(label) {
    this.dirty = true;
    this.emit('change', label);
  },

  styleFor(kind) {
    const s = this.settings;
    const style = { strokeColor: s.stroke, strokeWidth: s.stroke ? s.strokeWidth : 0 };
    if (kind === 'line' || kind === 'pencil') style.fillColor = null;
    else style.fillColor = s.fillType === 'none' ? null : s.fill;
    style.strokeJoin = 'round';
    style.strokeCap = 'round';
    return style;
  },
  applyFillSettings(item) {
    const s = this.settings;
    if (s.fillType === 'linear' || s.fillType === 'radial') {
      item.fillColor = makeGradient(item.bounds, s.gradient, s.fillType === 'radial');
    }
  }
};

export function gradientStops(g) {
  const st = Array.isArray(g.stops) && g.stops.length >= 2 ? g.stops : [[g.from, 0], [g.to, 1]];
  return [...st].sort((a, b) => a[1] - b[1]).map(([c, o]) => [c, Math.max(0, Math.min(1, o))]);
}

export function makeGradient(bounds, g, radial) {
  const c = bounds.center;
  const r = Math.max(bounds.width, bounds.height) / 2 || 1;
  const stops = gradientStops(g);
  if (radial) {
    return new paper.Color({ gradient: { stops, radial: true }, origin: c, destination: c.add(new paper.Point(r, 0)) });
  }
  const dir = new paper.Point({ length: r, angle: g.angle || 0 });
  return new paper.Color({ gradient: { stops }, origin: c.subtract(dir), destination: c.add(dir) });
}

export function colorToHex(color) {
  if (!color) return null;
  try {
    if (color.type === 'gradient') return color.gradient.stops[0].color.toCSS(true);
    return color.toCSS(true);
  } catch { return null; }
}

export function kindOf(item) {
  if (item.data && item.data.kind) return item.data.kind;
  if (item instanceof paper.PointText) return 'Text';
  if (item instanceof paper.Raster) return 'Image';
  if (item instanceof paper.CompoundPath) return 'Compound path';
  if (item instanceof paper.Group) return item.clipped ? 'Clip group' : 'Group';
  if (item instanceof paper.Path) return 'Path';
  return item.className;
}

// Z order helpers so operations respect stacking order across layers.
function orderPath(item) {
  const p = [];
  let it = item;
  while (it && it.parent) { p.unshift(it.index); it = it.parent; }
  if (it && it instanceof paper.Layer) p.unshift(it.index);
  return p;
}
export function sortByZ(items) {
  return [...items].sort((a, b) => {
    const pa = orderPath(a), pb = orderPath(b);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] ?? -1) - (pb[i] ?? -1);
      if (d) return d;
    }
    return 0;
  });
}

export { paper };
