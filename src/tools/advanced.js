// Professional tools: Artboard, Scissors, Knife, Eraser, Shape Builder,
// Rotate, Reflect and Gradient.
import { editor, paper, ACCENT, GUIDE, sortByZ, makeGradient } from '../core/editor.js';
import { history } from '../core/document.js';
import { overlayState, drawOverlay, renderUnder } from '../core/render.js';
import { planarDivide } from '../core/geometry.js';
import { PaperOffset } from 'paperjs-offset';
import { openDialog, field, el } from '../ui/dialogs.js';

const isPathLike = (it) => it instanceof paper.Path || it instanceof paper.CompoundPath;
const editableClosed = (it) => editor.isEditable(it) && isPathLike(it) && (it instanceof paper.CompoundPath || it.closed);

function editableShapes(boundsHint) {
  const pool = editor.selection.length ? editor.selection : editor.allTopLevelItems();
  const out = [];
  pool.forEach((it) => {
    if (!editor.isEditable(it)) return;
    if (isPathLike(it)) out.push(it);
    else if (it instanceof paper.Group && !it.clipped) it.getItems({ match: (c) => isPathLike(c) && !(c.parent instanceof paper.CompoundPath) }).forEach((c) => out.push(c));
  });
  return out.filter((it) => (it instanceof paper.CompoundPath || it.closed) && (!boundsHint || it.bounds.intersects(boundsHint)));
}

// Artboard tool -----------------------------------------------------------------------
const AB_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
function abHandlePoints(r) {
  return { nw: r.topLeft, n: r.topCenter, ne: r.topRight, e: r.rightCenter, se: r.bottomRight, s: r.bottomCenter, sw: r.bottomLeft, w: r.leftCenter };
}
export const artboardTool = {
  name: 'artboard',
  cursor: 'default',
  activate() {
    overlayState.artboardFrame = (ov, px) => {
      const r = editor.artboardRect();
      ov(new paper.Path.Rectangle({ rectangle: r, strokeColor: ACCENT, strokeWidth: px(2), dashArray: [px(6), px(4)], insert: false }));
      const pts = abHandlePoints(r);
      AB_HANDLES.forEach((h) => ov(new paper.Path.Rectangle({ center: pts[h], size: [px(9), px(9)], fillColor: '#ffffff', strokeColor: ACCENT, strokeWidth: px(1.5), insert: false })));
    };
    drawOverlay();
  },
  deactivate() { overlayState.artboardFrame = null; overlayState.marquee = null; drawOverlay(); },
  down(e) {
    const r = editor.artboardRect();
    const pts = abHandlePoints(r);
    const tol = 9 / editor.zoom;
    const h = AB_HANDLES.find((k) => pts[k].getDistance(e.point) <= tol);
    this.moved = false;
    if (h) { this.mode = 'resize'; this.handle = h; this.start = r.clone(); return; }
    const idx = editor.artboardAt(e.point);
    if (idx >= 0) {
      editor.setActiveArtboard(idx);
      this.mode = 'move';
      const rect = editor.artboardRect();
      this.items = editor.settings.moveArtworkWithArtboard
        ? editor.allTopLevelItems().filter((it) => editor.isEditable(it) && rect.contains(it.bounds.center))
        : [];
      if (e.isDouble) { this.mode = null; artboardOptions(); }
      drawOverlay();
      return;
    }
    this.mode = 'create';
  },
  drag(e) {
    this.moved = true;
    const ab = editor.doc.artboard;
    if (this.mode === 'move') {
      ab.x += e.delta.x; ab.y += e.delta.y;
      this.items.forEach((it) => it.translate(e.delta));
      renderUnder(); drawOverlay();
    } else if (this.mode === 'resize') {
      const s = this.start, h = this.handle;
      let { left, top, right, bottom } = s;
      if (h.includes('w')) left = Math.min(e.point.x, right - 1);
      if (h.includes('e')) right = Math.max(e.point.x, left + 1);
      if (h.includes('n')) top = Math.min(e.point.y, bottom - 1);
      if (h.includes('s')) bottom = Math.max(e.point.y, top + 1);
      Object.assign(ab, { x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top) });
      renderUnder(); drawOverlay();
    } else if (this.mode === 'create') {
      overlayState.marquee = new paper.Rectangle(e.downPoint, e.point);
      drawOverlay();
    }
  },
  up() {
    if (this.mode === 'create') {
      const r = overlayState.marquee;
      overlayState.marquee = null;
      if (r && r.width > 8 && r.height > 8) {
        editor.doc.artboards.push({ name: `Artboard ${editor.doc.artboards.length + 1}`, x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), background: '#ffffff', transparent: false });
        editor.doc.activeArtboard = editor.doc.artboards.length - 1;
        history.commit('New artboard');
        editor.emit('artboards'); editor.emit('doc');
      }
      renderUnder(); drawOverlay();
    } else if (this.moved && this.mode) {
      history.commit(this.mode === 'move' ? 'Move artboard' : 'Resize artboard');
      editor.emit('artboards'); editor.emit('doc');
    }
    this.mode = null;
  },
  key(e) {
    if ((e.key === 'Delete' || e.key === 'Backspace') && editor.doc.artboards.length > 1) {
      deleteArtboard(editor.doc.activeArtboard);
      return true;
    }
    return false;
  }
};

export function deleteArtboard(i) {
  if (editor.doc.artboards.length < 2) { editor.emit('toast', 'A document needs at least one artboard'); return; }
  editor.doc.artboards.splice(i, 1);
  editor.doc.activeArtboard = Math.max(0, Math.min(i, editor.doc.artboards.length - 1));
  history.commit('Delete artboard');
  editor.emit('artboards'); editor.emit('doc');
  renderUnder(); drawOverlay();
}

export function artboardOptions() {
  const ab = editor.doc.artboard;
  const name = field('Name', 'text', ab.name);
  const x = field('X', 'number', ab.x), y = field('Y', 'number', ab.y);
  const w = field('Width', 'number', ab.width), h = field('Height', 'number', ab.height);
  openDialog({
    title: 'Artboard options',
    body: [name.row, el('div', { class: 'grid2' }, x.row, y.row, w.row, h.row)],
    buttons: [{ label: 'Cancel' }, {
      label: 'Apply', primary: true, onClick: () => {
        Object.assign(ab, { name: name.input.value.trim() || ab.name, x: +x.input.value || 0, y: +y.input.value || 0, width: Math.max(1, +w.input.value || ab.width), height: Math.max(1, +h.input.value || ab.height) });
        history.commit('Artboard options');
        editor.emit('artboards'); editor.emit('doc'); renderUnder(); drawOverlay();
      }
    }]
  });
}

// Scissors --------------------------------------------------------------------------
export const scissorsTool = {
  name: 'scissors',
  cursor: 'crosshair',
  down(e) {
    const hit = editor.project.hitTest(e.point, { stroke: true, segments: true, curves: true, tolerance: 6 / editor.zoom, match: (h) => editor.isEditable(h.item) && h.item instanceof paper.Path });
    if (!hit) { editor.emit('toast', 'Click on a path outline to cut it'); return; }
    const path = hit.item;
    const loc = hit.location || path.getNearestLocation(e.point);
    const wasClosed = path.closed;
    const rest = path.splitAt(loc);
    if (rest && rest !== path) { rest.data = { ...path.data, kind: 'Cut path' }; editor.select([path, rest]); }
    else editor.select(path);
    history.commit(wasClosed ? 'Open path' : 'Cut path');
  }
};

// Knife ------------------------------------------------------------------------------
export const knifeTool = {
  name: 'knife',
  cursor: 'crosshair',
  down(e) { this.pts = [e.point]; },
  drag(e) {
    if (!this.pts) return;
    this.pts.push(e.point);
    const pts = this.pts;
    overlayState.extra = (ov, px) => ov(new paper.Path({ segments: pts, strokeColor: GUIDE, strokeWidth: px(1.5), insert: false }));
    drawOverlay();
  },
  up() {
    const pts = this.pts;
    this.pts = null;
    overlayState.extra = null;
    if (!pts || pts.length < 2) { drawOverlay(); return; }
    const line = new paper.Path({ segments: pts, insert: false });
    line.simplify(1 / editor.zoom);
    const ext = 1e5;
    const start = line.firstSegment.point, end = line.lastSegment.point;
    const t0 = line.getTangentAt(0) || end.subtract(start).normalize();
    const t1 = line.getTangentAt(line.length) || end.subtract(start).normalize();
    line.insert(0, start.subtract(t0.multiply(ext)));
    line.add(end.add(t1.multiply(ext)));
    const n = end.subtract(start).normalize().rotate(90).multiply(ext * 4);
    const poly = line.clone({ insert: false });
    poly.add(line.lastSegment.point.add(n));
    poly.add(line.firstSegment.point.add(n));
    poly.closed = true;
    const targets = editableShapes(line.bounds).filter((t) => t.getIntersections(line).length >= 2);
    const results = [];
    targets.forEach((t) => {
      const a = t.intersect(poly, { insert: false });
      const b = t.subtract(poly, { insert: false });
      const parts = [a, b].filter((p) => p && !p.isEmpty() && Math.abs(p.area) > 0.01);
      if (parts.length < 2) return;
      parts.forEach((p) => { p.style = t.style; p.data = { ...t.data, kind: 'Cut shape' }; p.insertAbove(t); results.push(p); });
      t.remove();
    });
    if (results.length) { editor.select(results); history.commit('Knife'); }
    else editor.emit('toast', 'Drag the knife fully across a filled shape');
    drawOverlay();
  }
};

// Eraser ------------------------------------------------------------------------------
export const eraserTool = {
  name: 'eraser',
  cursor: 'crosshair',
  down(e) { this.pts = [e.point]; this.preview(); },
  drag(e) { if (this.pts) { this.pts.push(e.point); this.preview(); } },
  preview() {
    const pts = this.pts, r = editor.settings.eraserSize / 2;
    overlayState.extra = (ov, px) => {
      const p = pts.length > 1 ? new paper.Path({ segments: pts, insert: false }) : null;
      if (p) ov(Object.assign(p, { strokeColor: 'rgba(239,68,68,0.35)', strokeWidth: r * 2, strokeCap: 'round', strokeJoin: 'round' }));
      ov(new paper.Path.Circle({ center: pts[pts.length - 1], radius: r, strokeColor: '#ef4444', strokeWidth: px(1), insert: false }));
    };
    drawOverlay();
  },
  up() {
    const pts = this.pts;
    this.pts = null;
    overlayState.extra = null;
    if (!pts) return;
    const r = editor.settings.eraserSize / 2;
    let shape;
    if (pts.length < 2 || pts[0].getDistance(pts[pts.length - 1]) < 0.5 && pts.length < 3) {
      shape = new paper.Path.Circle({ center: pts[0], radius: r, insert: false });
    } else {
      const line = new paper.Path({ segments: pts, insert: false });
      line.simplify(0.5 / editor.zoom);
      shape = PaperOffset.offsetStroke(line, r, { cap: 'round', join: 'round', insert: false });
    }
    const targets = editableShapes(shape.bounds).filter((t) => t.bounds.intersects(shape.bounds));
    let changed = 0;
    const kept = [];
    targets.forEach((t) => {
      if (!t.intersects(shape) && !shape.contains(t.interiorPoint) && !t.contains(shape.interiorPoint)) return;
      const res = t.subtract(shape, { insert: false });
      changed++;
      if (res && !res.isEmpty() && Math.abs(res.area) > 0.01) { res.style = t.style; res.data = { ...t.data }; res.insertAbove(t); kept.push(res); }
      t.remove();
    });
    if (changed) { editor.select(kept); history.commit('Erase'); }
    drawOverlay();
  }
};

// Shape Builder -------------------------------------------------------------------------
export const shapeBuilderTool = {
  name: 'shapebuilder',
  cursor: 'crosshair',
  regions: [],
  activate() {
    this.sources = sortByZ(editor.selection.filter((it) => isPathLike(it) && editor.isEditable(it)));
    if (this.sources.length < 2) {
      this.regions = [];
      editor.emit('toast', 'Select two or more overlapping shapes, then use the Shape Builder');
      return;
    }
    this.regions = planarDivide(this.sources);
    this.draw(null, []);
  },
  deactivate() { this.regions = []; overlayState.extra = null; drawOverlay(); },
  regionAt(p) { for (let i = this.regions.length - 1; i >= 0; i--) if (this.regions[i].contains(p)) return this.regions[i]; return null; },
  draw(hover, picked, erase = false) {
    const regions = this.regions;
    overlayState.extra = (ov, px) => {
      regions.forEach((r) => {
        const c = r.clone({ insert: false });
        c.fillColor = null; c.strokeColor = ACCENT; c.strokeWidth = px(1); c.dashArray = [px(3), px(3)];
        ov(c);
      });
      [...new Set([hover, ...picked].filter(Boolean))].forEach((r) => {
        const c = r.clone({ insert: false });
        c.fillColor = erase ? 'rgba(239,68,68,0.55)' : 'rgba(12,14,32,0.45)';
        c.strokeColor = erase ? '#ef4444' : '#ffffff'; c.strokeWidth = px(2.5); c.dashArray = null;
        ov(c);
      });
    };
    drawOverlay();
  },
  move(e) { if (this.regions.length) this.draw(this.regionAt(e.point), []); },
  down(e) {
    if (!this.regions.length) this.activate();
    if (!this.regions.length) return;
    this.picked = [];
    this.erase = e.modifiers.alt;
    const r = this.regionAt(e.point);
    if (r) this.picked.push(r);
    this.draw(null, this.picked, this.erase);
  },
  drag(e) {
    if (!this.picked) return;
    const r = this.regionAt(e.point);
    if (r && !this.picked.includes(r)) this.picked.push(r);
    this.draw(null, this.picked, this.erase);
  },
  up() {
    const picked = this.picked;
    this.picked = null;
    if (!picked || !picked.length) return;
    let regions = this.regions.filter((r) => !picked.includes(r));
    if (!this.erase) {
      let merged = picked[0].clone({ insert: false });
      picked.slice(1).forEach((p) => { merged = merged.unite(p, { insert: false }); });
      merged.style = picked[0].style;
      merged.data = { kind: 'Built shape' };
      regions = [...regions, merged];
    }
    const top = this.sources[this.sources.length - 1];
    const results = regions.map((r) => { const c = r.clone({ insert: false }); c.insertAbove(top); return c; });
    this.sources.forEach((s) => s.remove());
    editor.select(results);
    history.commit(this.erase ? 'Shape Builder erase' : 'Shape Builder merge');
    this.sources = results;
    this.regions = results.length > 1 ? planarDivide(sortByZ(results)) : [];
    this.draw(null, []);
  }
};

// Rotate and Reflect -------------------------------------------------------------------
function originMarker(origin) {
  return (ov, px) => {
    if (!origin) return;
    ov(new paper.Path.Circle({ center: origin, radius: px(5), strokeColor: ACCENT, strokeWidth: px(1.5), insert: false }));
    ov(new paper.Path.Line({ from: origin.add([px(-9), 0]), to: origin.add([px(9), 0]), strokeColor: ACCENT, strokeWidth: px(1), insert: false }));
    ov(new paper.Path.Line({ from: origin.add([0, px(-9)]), to: origin.add([0, px(9)]), strokeColor: ACCENT, strokeWidth: px(1), insert: false }));
  };
}

function transformTool(kind) {
  return {
    name: kind,
    cursor: 'crosshair',
    activate() {
      const b = editor.selectionBounds();
      this.origin = b ? b.center : null;
      overlayState.extra = originMarker(this.origin);
      drawOverlay();
    },
    deactivate() { overlayState.extra = null; drawOverlay(); },
    down(e) {
      if (!editor.selection.length) { editor.emit('toast', 'Select objects first'); this.mode = null; return; }
      if (!this.origin) this.origin = editor.selectionBounds().center;
      this.mode = 'pending';
      this.copied = false;
    },
    drag(e) {
      if (!this.mode) return;
      const o = this.origin;
      if (this.mode === 'pending') {
        this.mode = 'drag';
        this.startAngle = e.downPoint.subtract(o).angle;
        this.applied = 0;
        if (e.modifiers.alt) { editor.select(editor.selection.map((it) => { const c = it.clone(); c.insertAbove(it); return c; })); this.copied = true; }
        this.originals = editor.selection.map((it) => it.exportJSON({ asString: false }));
      }
      let ang = e.point.subtract(o).angle;
      if (kind === 'rotate') {
        let delta = ang - this.startAngle;
        if (e.modifiers.shift) delta = Math.round(delta / 45) * 45;
        const step = delta - this.applied;
        editor.selection.forEach((it) => it.rotate(step, o));
        this.applied = delta;
      } else {
        if (e.modifiers.shift) ang = Math.round(ang / 45) * 45;
        editor.selection.forEach((it, i) => {
          it.importJSON(this.originals[i]);
          reflect(it, o, ang);
        });
        overlayState.extra = (ov, px) => {
          originMarker(o)(ov, px);
          const d = new paper.Point({ length: 5000, angle: ang });
          ov(new paper.Path.Line({ from: o.subtract(d), to: o.add(d), strokeColor: GUIDE, strokeWidth: px(1), dashArray: [px(5), px(4)], insert: false }));
        };
      }
      drawOverlay();
    },
    up(e) {
      const mode = this.mode;
      this.mode = null;
      if (mode === 'pending') {
        if (e.modifiers.alt) { this.origin = e.point; transformDialog(kind, this.origin); }
        else this.origin = e.point;
        overlayState.extra = originMarker(this.origin);
        drawOverlay();
        return;
      }
      if (mode === 'drag') {
        overlayState.extra = originMarker(this.origin);
        history.commit(kind === 'rotate' ? (this.copied ? 'Rotate copy' : 'Rotate') : (this.copied ? 'Reflect copy' : 'Reflect'));
        editor.emit('selection');
      }
    }
  };
}

export function reflect(item, origin, angle) {
  item.rotate(-angle, origin);
  item.scale(1, -1, origin);
  item.rotate(angle, origin);
}

function transformDialog(kind, origin) {
  const isRot = kind === 'rotate';
  const angle = field(isRot ? 'Angle (degrees)' : 'Axis angle (0 horizontal, 90 vertical)', 'number', isRot ? 45 : 90);
  const apply = (copy) => {
    const a = +angle.input.value || 0;
    let items = editor.selection;
    if (copy) items = items.map((it) => { const c = it.clone(); c.insertAbove(it); return c; });
    items.forEach((it) => (isRot ? it.rotate(a, origin) : reflect(it, origin, a)));
    editor.select(items);
    history.commit(isRot ? 'Rotate' : 'Reflect');
  };
  openDialog({ title: isRot ? 'Rotate' : 'Reflect', body: [angle.row], buttons: [{ label: 'Cancel' }, { label: 'Copy', onClick: () => apply(true) }, { label: 'OK', primary: true, onClick: () => apply(false) }] });
}

export const rotateTool = transformTool('rotate');
export const reflectTool = transformTool('reflect');

// Gradient tool --------------------------------------------------------------------------
export const gradientTool = {
  name: 'gradient',
  cursor: 'crosshair',
  down(e) {
    if (!editor.selection.length) {
      const hit = editor.project.hitTest(e.point, { fill: true, tolerance: 4 / editor.zoom, match: (h) => editor.isEditable(h.item) });
      if (hit) editor.select(editor.topLevel(hit.item));
    }
    this.active = editor.selection.length > 0;
  },
  drag(e) {
    if (!this.active) return;
    const radial = e.modifiers.alt;
    const g = editor.settings.gradient;
    editor.selection.forEach((it) => {
      const cur = it.fillColor;
      const stops = cur && cur.type === 'gradient' ? cur.gradient.stops.map((s) => [s.color.toCSS(true), s.offset]) : (g.stops || [[g.from, 0], [g.to, 1]]);
      it.fillColor = new paper.Color({ gradient: { stops, radial }, origin: e.downPoint, destination: e.point });
    });
    overlayState.extra = (ov, px) => {
      ov(new paper.Path.Line({ from: e.downPoint, to: e.point, strokeColor: '#ffffff', strokeWidth: px(3), insert: false }));
      ov(new paper.Path.Line({ from: e.downPoint, to: e.point, strokeColor: '#111827', strokeWidth: px(1), insert: false }));
      [e.downPoint, e.point].forEach((p) => ov(new paper.Path.Circle({ center: p, radius: px(5), fillColor: '#ffffff', strokeColor: '#111827', strokeWidth: px(1), insert: false })));
    };
    drawOverlay();
    this.changed = true;
  },
  up() {
    overlayState.extra = null;
    if (this.changed) { editor.settings.fillType = 'linear'; history.commit('Gradient'); editor.emit('selection'); }
    this.changed = false;
    drawOverlay();
  }
};

export { makeGradient };
