// Selection tool: pick, marquee, move with smart guides, scale and rotate.
import { editor, paper } from '../core/editor.js';
import { history } from '../core/document.js';
import { overlayState, drawOverlay } from '../core/render.js';
import { editText } from './text.js';
import { guideAt, dragGuide } from '../core/guides.js';

const CURSORS = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', rotate: 'crosshair'
};

export function hitItem(point, { deep = false } = {}) {
  const hit = editor.project.hitTest(point, {
    fill: true, stroke: true, segments: false, tolerance: 6 / editor.zoom,
    match: (h) => editor.isEditable(h.item)
  });
  if (!hit) return null;
  if (deep) return hit.item;
  // Inside an entered (isolated) group, pick its direct children.
  const g = editor.enteredGroup;
  if (g && g.isInserted() && hit.item.isDescendant(g)) {
    let it = hit.item;
    while (it.parent && it.parent !== g) it = it.parent;
    return it;
  }
  return editor.topLevel(hit.item);
}

export function handleAt(point) {
  const tol = 9 / editor.zoom;
  return editor.handles.find((h) => h.point.getDistance(point) <= tol) || null;
}

function snapCandidates() {
  const xs = [], ys = [];
  editor.doc.artboards.forEach((ab) => {
    const r = editor.artboardRect(ab);
    xs.push(r.left, r.center.x, r.right); ys.push(r.top, r.center.y, r.bottom);
  });
  if (editor.settings.showGuides) editor.doc.guides.forEach((g) => (g.axis === 'x' ? xs : ys).push(g.pos));
  const items = editor.allTopLevelItems().filter((it) => !editor.selection.includes(it) && it.visible).slice(0, 300);
  items.forEach((it) => {
    const b = it.bounds;
    xs.push(b.left, b.center.x, b.right); ys.push(b.top, b.center.y, b.bottom);
  });
  return { xs, ys };
}

function closest(values, candidates, threshold) {
  let best = null;
  values.forEach((v) => candidates.forEach((c) => {
    const d = c - v;
    if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: c };
  }));
  return best;
}

export const selectTool = {
  name: 'select',
  cursor: 'default',
  mode: null,

  down(e) {
    this.mode = null;
    this.moved = false;
    const handle = editor.selection.length ? handleAt(e.point) : null;
    if (handle) {
      const b = editor.selectionBounds();
      this.mode = handle.name === 'rotate' ? 'rotate' : 'scale';
      this.handle = handle.name;
      this.startBounds = b.clone();
      this.center = b.center;
      if (this.mode === 'rotate') {
        this.lastAngle = e.point.subtract(this.center).angle;
        this.totalAngle = 0;
        this.appliedAngle = 0;
      } else {
        const opp = { nw: 'bottomRight', n: 'bottomCenter', ne: 'bottomLeft', e: 'leftCenter', se: 'topLeft', s: 'topCenter', sw: 'topRight', w: 'rightCenter' };
        this.anchor = b[opp[handle.name]];
        this.lastW = b.width || 1; this.lastH = b.height || 1;
      }
      return;
    }
    let item = hitItem(e.point);
    if (editor.enteredGroup && (!item || !item.isDescendant(editor.enteredGroup))) {
      editor.enteredGroup = null;
      item = hitItem(e.point);
    }
    if (item && e.isDouble && item instanceof paper.PointText) {
      editText(item);
      return;
    }
    if (item && e.isDouble && item instanceof paper.Group && !item.clipped) {
      // Double click a group to enter it and work on the objects inside.
      editor.enteredGroup = item;
      const inner = hitItem(e.point);
      if (inner) { editor.select(inner); this.mode = 'move'; this.prepareMove(e); return; }
    }
    if (item) {
      if (e.modifiers.shift) editor.select(item, { add: true });
      else if (!editor.selection.includes(item)) editor.select(item);
      this.mode = editor.selection.length ? 'move' : null;
      if (this.mode) this.prepareMove(e);
    } else {
      const guide = guideAt(e.point);
      if (guide) { this.mode = null; dragGuide(guide, false); return; }
      if (!e.modifiers.shift) editor.clearSelection();
      this.mode = 'marquee';
      this.additive = e.modifiers.shift;
    }
  },

  prepareMove(e) {
    this.startBounds = editor.selectionBounds();
    this.applied = new paper.Point(0, 0);
    this.cands = editor.settings.smartGuides ? snapCandidates() : null;
    this.duplicated = false;
  },

  drag(e) {
    if (!this.mode) return;
    this.moved = true;
    if (this.mode === 'marquee') {
      overlayState.marquee = new paper.Rectangle(e.downPoint, e.point);
      drawOverlay();
      return;
    }
    if (this.mode === 'move') return this.dragMove(e);
    if (this.mode === 'scale') return this.dragScale(e);
    if (this.mode === 'rotate') return this.dragRotate(e);
  },

  dragMove(e) {
    if (e.modifiers.alt && !this.duplicated) {
      const copies = editor.selection.map((it) => { const c = it.clone(); c.insertAbove(it); return c; });
      editor.select(copies);
      this.duplicated = true;
    }
    let total = e.totalDelta;
    if (e.modifiers.shift) {
      total = Math.abs(total.x) > Math.abs(total.y) ? new paper.Point(total.x, 0) : new paper.Point(0, total.y);
    }
    overlayState.guides = [];
    const b0 = this.startBounds;
    if (editor.settings.snapToGrid) {
      const g = editor.settings.gridSize;
      const tl = b0.topLeft.add(total);
      total = total.add(new paper.Point(Math.round(tl.x / g) * g - tl.x, Math.round(tl.y / g) * g - tl.y));
    } else if (this.cands) {
      const th = 6 / editor.zoom;
      const nb = b0.clone(); nb.point = nb.point.add(total);
      const sx = closest([nb.left, nb.center.x, nb.right], this.cands.xs, th);
      const sy = closest([nb.top, nb.center.y, nb.bottom], this.cands.ys, th);
      if (sx) {
        total = total.add(new paper.Point(sx.d, 0));
        overlayState.guides.push({ from: new paper.Point(sx.at, -100000), to: new paper.Point(sx.at, 100000) });
      }
      if (sy) {
        total = total.add(new paper.Point(0, sy.d));
        overlayState.guides.push({ from: new paper.Point(-100000, sy.at), to: new paper.Point(100000, sy.at) });
      }
    }
    const step = total.subtract(this.applied);
    editor.selection.forEach((it) => it.translate(step));
    this.applied = total;
    drawOverlay();
    editor.emit('transform');
  },

  dragScale(e) {
    const h = this.handle;
    const a = this.anchor;
    const b0 = this.startBounds;
    let nw = this.lastW, nh = this.lastH;
    if (h.includes('e')) nw = e.point.x - a.x;
    if (h.includes('w')) nw = a.x - e.point.x;
    if (h.includes('s')) nh = e.point.y - a.y;
    if (h.includes('n')) nh = a.y - e.point.y;
    const corner = h.length === 2;
    if (e.modifiers.shift && corner) {
      const bw = b0.width || 1, bh = b0.height || 1;
      const r = Math.max(Math.abs(nw) / bw, Math.abs(nh) / bh);
      nw = Math.sign(nw || 1) * bw * r;
      nh = Math.sign(nh || 1) * bh * r;
    }
    if (Math.abs(nw) < 1) nw = Math.sign(nw || 1);
    if (Math.abs(nh) < 1) nh = Math.sign(nh || 1);
    const sx = h === 'n' || h === 's' ? 1 : nw / this.lastW;
    const sy = h === 'e' || h === 'w' ? 1 : nh / this.lastH;
    const origin = e.modifiers.alt ? this.startBounds.center : a;
    editor.selection.forEach((it) => it.scale(sx, sy, origin));
    if (h !== 'n' && h !== 's') this.lastW = nw;
    if (h !== 'e' && h !== 'w') this.lastH = nh;
    drawOverlay();
    editor.emit('transform');
  },

  dragRotate(e) {
    const ang = e.point.subtract(this.center).angle;
    let d = ang - this.lastAngle;
    if (d > 180) d -= 360; if (d < -180) d += 360;
    this.totalAngle += d;
    this.lastAngle = ang;
    let target = this.totalAngle;
    if (e.modifiers.shift) target = Math.round(target / 15) * 15;
    const step = target - this.appliedAngle;
    if (step) editor.selection.forEach((it) => it.rotate(step, this.center));
    this.appliedAngle = target;
    drawOverlay();
    editor.emit('transform');
  },

  up(e) {
    overlayState.guides = [];
    if (this.mode === 'marquee') {
      const rect = overlayState.marquee;
      overlayState.marquee = null;
      if (rect && rect.width + rect.height > 2 / editor.zoom) {
        const hits = editor.allTopLevelItems().filter((it) => editor.isEditable(it) && it.bounds.intersects(rect));
        if (this.additive) editor.select(hits.filter((h) => !editor.selection.includes(h)), { add: true });
        else editor.select(hits);
      }
      drawOverlay();
    } else if (this.moved && this.mode) {
      const labels = { move: this.duplicated ? 'Duplicate' : 'Move', scale: 'Scale', rotate: 'Rotate' };
      history.commit(labels[this.mode]);
      editor.emit('selection');
    }
    this.mode = null;
  },

  move(e) {
    const h = editor.selection.length ? handleAt(e.point) : null;
    if (h) { editor.stage.style.cursor = CURSORS[h.name]; if (overlayState.hover) { overlayState.hover = null; drawOverlay(); } return; }
    const item = hitItem(e.point);
    editor.stage.style.cursor = !item && guideAt(e.point) ? 'move' : 'default';
    if (item !== overlayState.hover) { overlayState.hover = item; drawOverlay(); }
  },

  deactivate() { overlayState.hover = null; overlayState.marquee = null; drawOverlay(); }
};
