// Drawing tools: pencil, brush, rectangle, ellipse, polygon, star, line.
import { editor, paper } from '../core/editor.js';
import { history } from '../core/document.js';
import { openDialog, field } from '../ui/dialogs.js';

function finishItem(item, label) {
  editor.applyFillSettings(item);
  editor.select(item);
  history.commit(label);
}

export const pencilTool = {
  name: 'pencil',
  cursor: 'crosshair',
  down(e) {
    const layer = editor.drawingLayer();
    if (!layer) return;
    this.path = new paper.Path(editor.styleFor('pencil'));
    this.path.data.kind = 'Pencil stroke';
    layer.addChild(this.path);
    this.path.add(e.point);
  },
  drag(e) {
    if (!this.path) return;
    if (e.point.getDistance(this.path.lastSegment.point) * editor.zoom > 1.5) this.path.add(e.point);
  },
  up(e) {
    const path = this.path;
    this.path = null;
    if (!path) return;
    if (path.segments.length < 2) { path.remove(); return; }
    const closeDist = 12 / editor.zoom;
    if (path.segments.length > 8 && path.firstSegment.point.getDistance(path.lastSegment.point) < closeDist) {
      path.closed = true;
      path.fillColor = editor.settings.fillType === 'none' ? null : editor.settings.fill;
    }
    const tol = 0.5 + (editor.settings.smoothing / 100) * 12;
    path.simplify(tol / Math.max(0.25, editor.zoom));
    finishItem(path, 'Pencil');
  }
};

// The brush draws filled, pressure sensitive strokes (stylus and pen tablets).
export const brushTool = {
  name: 'brush',
  cursor: 'crosshair',
  down(e) {
    const layer = editor.drawingLayer();
    if (!layer) return;
    this.layer = layer;
    this.pts = [{ p: e.point, w: this.width(e) }];
  },
  width(e) {
    const base = Math.max(1, editor.settings.strokeWidth * 2);
    const pr = e.pointerType === 'mouse' ? 0.5 : (e.pressure || 0.5);
    return base * (0.35 + pr * 1.3);
  },
  drag(e) {
    if (!this.pts) return;
    const last = this.pts[this.pts.length - 1];
    if (e.point.getDistance(last.p) * editor.zoom < 2) return;
    this.pts.push({ p: e.point, w: this.width(e) });
    this.build(true);
  },
  build(preview) {
    if (this.shape) this.shape.remove();
    const pts = this.pts;
    if (pts.length < 2) return null;
    const left = [], right = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p;
      const n = b.subtract(a).normalize().rotate(90);
      const taper = Math.min(1, i / 4, (pts.length - 1 - i) / 4 + 0.25);
      const w = (pts[i].w / 2) * Math.max(0.15, taper);
      left.push(pts[i].p.add(n.multiply(w)));
      right.unshift(pts[i].p.subtract(n.multiply(w)));
    }
    const shape = new paper.Path({ segments: [...left, ...right], closed: true, fillColor: editor.settings.stroke || editor.settings.fill || '#000', strokeColor: null });
    shape.data.kind = 'Brush stroke';
    this.layer.addChild(shape);
    if (!preview) shape.simplify(0.6 / Math.max(0.25, editor.zoom));
    this.shape = shape;
    return shape;
  },
  up() {
    if (!this.pts) return;
    const shape = this.build(false);
    this.pts = null;
    this.shape = null;
    if (shape) { editor.select(shape); history.commit('Brush'); }
  }
};

function shapeTool(kind) {
  return {
    name: kind,
    cursor: 'crosshair',
    down(e) {
      this.layer = editor.drawingLayer();
      this.item = null;
    },
    rectFor(e) {
      let a = e.downPoint, b = e.point;
      let d = b.subtract(a);
      if (e.modifiers.shift) {
        const m = Math.max(Math.abs(d.x), Math.abs(d.y));
        d = new paper.Point(Math.sign(d.x || 1) * m, Math.sign(d.y || 1) * m);
      }
      if (e.modifiers.alt) return new paper.Rectangle(a.subtract(d), a.add(d));
      return new paper.Rectangle(a, a.add(d));
    },
    build(e) {
      const s = editor.settings;
      const style = editor.styleFor(kind === 'line' ? 'line' : 'shape');
      let item;
      if (kind === 'rectangle') {
        const r = this.rectFor(e);
        item = new paper.Path.Rectangle({ rectangle: r, radius: Math.min(s.cornerRadius, r.width / 2, r.height / 2), insert: false });
        item.data.kind = s.cornerRadius ? 'Rounded rectangle' : 'Rectangle';
      } else if (kind === 'ellipse') {
        item = new paper.Path.Ellipse({ rectangle: this.rectFor(e), insert: false });
        item.data.kind = 'Ellipse';
      } else if (kind === 'polygon' || kind === 'star') {
        const v = e.point.subtract(e.downPoint);
        const r = Math.max(1, v.length);
        const angle = e.modifiers.shift ? 0 : v.angle + 90;
        if (kind === 'polygon') {
          item = new paper.Path.RegularPolygon({ center: e.downPoint, sides: Math.max(3, s.sides), radius: r, insert: false });
          item.data.kind = `Polygon ${Math.max(3, s.sides)} sides`;
        } else {
          item = new paper.Path.Star({ center: e.downPoint, points: Math.max(3, s.points), radius1: r, radius2: r * s.innerRatio, insert: false });
          item.data.kind = `Star ${Math.max(3, s.points)} points`;
        }
        item.rotate(angle, e.downPoint);
      } else if (kind === 'line') {
        let to = e.point;
        if (e.modifiers.shift) {
          const v = to.subtract(e.downPoint);
          to = e.downPoint.add(new paper.Point({ length: v.length, angle: Math.round(v.angle / 45) * 45 }));
        }
        item = new paper.Path.Line({ from: e.downPoint, to, insert: false });
        item.data.kind = 'Line';
        if (!style.strokeColor) style.strokeColor = editor.settings.fill || '#000';
        if (!style.strokeWidth) style.strokeWidth = 2;
      }
      item.set(style);
      return item;
    },
    drag(e) {
      if (!this.layer) return;
      const kept = this.item;
      this.item = this.build(e);
      this.layer.addChild(this.item);
      if (kept) kept.remove();
    },
    up(e) {
      if (!this.layer) return;
      const item = this.item;
      this.item = null;
      if (!item) {
        if (kind !== 'line') askSize(kind, e.point, this.layer);
        return;
      }
      if (item.bounds.width < 0.5 && item.bounds.height < 0.5) { item.remove(); return; }
      finishItem(item, `Draw ${item.data.kind}`);
    }
  };
}

function askSize(kind, point, layer) {
  const s = editor.settings;
  const w = field('Width', 'number', 100);
  const h = field('Height', 'number', 100);
  openDialog({
    title: kind === 'rectangle' || kind === 'ellipse' ? `New ${kind}` : `New ${kind}`,
    body: [w.row, ...(kind === 'rectangle' || kind === 'ellipse' ? [h.row] : [])],
    buttons: [
      { label: 'Cancel' },
      {
        label: 'Create', primary: true, onClick: () => {
          const W = Math.max(1, +w.input.value || 100), H = Math.max(1, +h.input.value || 100);
          let item;
          if (kind === 'rectangle') item = new paper.Path.Rectangle({ point, size: [W, H], radius: Math.min(s.cornerRadius, W / 2, H / 2), insert: false });
          else if (kind === 'ellipse') item = new paper.Path.Ellipse({ point, size: [W, H], insert: false });
          else if (kind === 'polygon') item = new paper.Path.RegularPolygon({ center: point, sides: s.sides, radius: W / 2, insert: false });
          else item = new paper.Path.Star({ center: point, points: s.points, radius1: W / 2, radius2: (W / 2) * s.innerRatio, insert: false });
          item.set(editor.styleFor('shape'));
          item.data.kind = kind[0].toUpperCase() + kind.slice(1);
          layer.addChild(item);
          finishItem(item, `Draw ${kind}`);
        }
      }
    ]
  });
}

export const rectangleTool = shapeTool('rectangle');
export const ellipseTool = shapeTool('ellipse');
export const polygonTool = shapeTool('polygon');
export const starTool = shapeTool('star');
export const lineTool = shapeTool('line');
