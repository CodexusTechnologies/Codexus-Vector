// Pen tool: click for corner points, drag for smooth bezier points.
import { editor, paper, ACCENT } from '../core/editor.js';
import { history } from '../core/document.js';
import { overlayState, drawOverlay } from '../core/render.js';

function constrain(from, to) {
  const v = to.subtract(from);
  const ang = Math.round(v.angle / 45) * 45;
  return from.add(new paper.Point({ length: v.length, angle: ang }));
}

export const penTool = {
  name: 'pen',
  cursor: 'crosshair',
  path: null,
  hover: null,

  down(e) {
    const layer = editor.drawingLayer();
    if (!layer) return;
    const tol = 8 / editor.zoom;
    if (!this.path) {
      // Continue an existing open path when clicking one of its end points.
      const hit = editor.project.hitTest(e.point, { segments: true, tolerance: tol, match: (h) => editor.isEditable(h.item) && h.item instanceof paper.Path && !h.item.closed });
      if (hit && (hit.segment.isFirst() || hit.segment.isLast())) {
        this.path = hit.item;
        if (hit.segment.isFirst()) this.path.reverse();
        this.continuing = true;
        editor.select(this.path);
        this.dragging = this.path.lastSegment;
        return;
      }
      const style = editor.styleFor('path');
      this.path = new paper.Path(style);
      this.path.data.kind = 'Path';
      this.continuing = false;
      layer.addChild(this.path);
    }
    let p = e.point;
    const segs = this.path.segments;
    if (segs.length >= 2 && segs[0].point.getDistance(p) < tol) {
      this.path.closed = true;
      this.dragging = this.path.firstSegment;
      this.closing = true;
      return;
    }
    if (e.modifiers.shift && segs.length) p = constrain(this.path.lastSegment.point, p);
    this.path.add(p);
    this.dragging = this.path.lastSegment;
    editor.select(this.path);
  },

  drag(e) {
    if (!this.dragging) return;
    let v = e.point.subtract(this.dragging.point);
    if (e.modifiers.shift) v = new paper.Point({ length: v.length, angle: Math.round(v.angle / 45) * 45 });
    if (this.closing) {
      this.dragging.handleIn = v.multiply(-1);
      if (!e.modifiers.alt) this.dragging.handleOut = v;
    } else {
      this.dragging.handleOut = v;
      if (!e.modifiers.alt) this.dragging.handleIn = v.multiply(-1);
    }
    this.showPreview(null);
  },

  up() {
    this.dragging = null;
    if (this.closing) { this.closing = false; this.finish(); }
    else this.showPreview(null);
  },

  move(e) {
    if (!this.path) {
      overlayState.extra = null; drawOverlay(); return;
    }
    let p = e.point;
    if (e.modifiers.shift) p = constrain(this.path.lastSegment.point, p);
    this.showPreview(p);
  },

  showPreview(p) {
    const path = this.path;
    overlayState.extra = (ov, px) => {
      if (!path || !path.isInserted()) return;
      const last = path.lastSegment;
      if (p && last) {
        const pr = new paper.Path({ insert: false, strokeColor: ACCENT, strokeWidth: px(1.2), dashArray: [px(4), px(3)] });
        pr.add(new paper.Segment(last.point, null, last.handleOut));
        pr.add(p);
        ov(pr);
      }
      path.segments.forEach((s, i) => {
        const isFirst = i === 0;
        ov(new paper.Path.Rectangle({ insert: false, center: s.point, size: [px(isFirst ? 9 : 7), px(isFirst ? 9 : 7)], fillColor: isFirst ? ACCENT : '#ffffff', strokeColor: ACCENT, strokeWidth: px(1.2) }));
        ['handleIn', 'handleOut'].forEach((h) => {
          if (s[h].isZero()) return;
          const hp = s.point.add(s[h]);
          ov(new paper.Path.Line({ insert: false, from: s.point, to: hp, strokeColor: ACCENT, strokeWidth: px(1) }));
          ov(new paper.Path.Circle({ insert: false, center: hp, radius: px(3.5), fillColor: ACCENT }));
        });
      });
    };
    drawOverlay();
  },

  finish() {
    if (!this.path) return;
    const path = this.path;
    this.path = null;
    this.dragging = null;
    overlayState.extra = null;
    if (path.segments.length < 2) {
      path.remove();
      editor.clearSelection();
    } else {
      if (!path.closed) path.fillColor = path.fillColor && path.segments.length > 2 ? path.fillColor : null;
      editor.applyFillSettings(path);
      editor.select(path);
      history.commit(this.continuing ? 'Extend path' : 'Pen path');
    }
    drawOverlay();
  },

  key(e) {
    if (e.key === 'Enter' || e.key === 'Escape') { this.finish(); return true; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && this.path) {
      if (this.path.segments.length > 1) this.path.lastSegment.remove(); else { this.path.remove(); this.path = null; }
      this.showPreview(null);
      return true;
    }
    return false;
  },

  deactivate() { this.finish(); }
};
