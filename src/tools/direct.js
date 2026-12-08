// Direct selection tool: edit anchor points and bezier handles.
import { editor, paper } from '../core/editor.js';
import { history } from '../core/document.js';
import { overlayState, drawOverlay } from '../core/render.js';

function pathOf(item) {
  if (item instanceof paper.Path) return item;
  return null;
}

function editablePaths() {
  const out = [];
  editor.selection.forEach((it) => {
    if (it instanceof paper.Path) out.push(it);
    else if (it instanceof paper.CompoundPath) out.push(...it.children);
  });
  return out;
}

export function selectedSegments() {
  const segs = [];
  editablePaths().forEach((p) => p.segments.forEach((s) => { if (s.selected) segs.push(s); }));
  return segs;
}

function isSmooth(seg) {
  if (seg.handleIn.isZero() || seg.handleOut.isZero()) return false;
  return Math.abs(Math.abs(seg.handleIn.angle - seg.handleOut.angle) - 180) < 3;
}

export const directTool = {
  name: 'direct',
  cursor: 'default',

  down(e) {
    this.mode = null;
    this.moved = false;
    const tol = 7 / editor.zoom;
    // Handles and points of already selected paths come first.
    const hit = editor.project.hitTest(e.point, {
      segments: true, handles: true, stroke: true, fill: true, tolerance: tol,
      match: (h) => editor.isEditable(h.item) && (h.type === 'fill' || h.type === 'stroke' || h.type === 'segment' || editor.selection.includes(h.item) || editor.selection.includes(h.item.parent))
    });
    if (!hit) {
      if (!e.modifiers.shift) { editablePaths().forEach((p) => p.segments.forEach((s) => (s.selected = false))); editor.clearSelection(); }
      this.mode = 'marquee';
      return;
    }
    const item = hit.item;
    const owner = item.parent instanceof paper.CompoundPath ? item.parent : item;
    if (!editor.selection.includes(owner)) {
      editor.select(e.modifiers.shift ? [...editor.selection, owner] : owner);
    }
    if (hit.type === 'segment') {
      const seg = hit.segment;
      if (e.modifiers.alt) {
        if (seg.hasHandles()) seg.clearHandles(); else seg.smooth();
        history.commit('Convert point');
        return;
      }
      if (!e.modifiers.shift && !seg.selected) editablePaths().forEach((p) => p.segments.forEach((s) => (s.selected = false)));
      if (e.modifiers.shift) seg.selected = !seg.selected; else seg.selected = true;
      this.mode = 'points';
    } else if (hit.type === 'handle-in' || hit.type === 'handle-out') {
      this.mode = 'handle';
      this.segment = hit.segment;
      this.which = hit.type === 'handle-in' ? 'handleIn' : 'handleOut';
      this.keepSmooth = isSmooth(hit.segment) && !e.modifiers.alt;
    } else if (hit.type === 'stroke' && e.isDouble && pathOf(item)) {
      const loc = item.getNearestLocation(e.point);
      if (loc) { item.divideAt(loc); history.commit('Add anchor point'); }
      editor.syncPaperSelection();
      return;
    } else {
      // Clicking a fill or stroke selects the whole object and drags it.
      editablePaths().forEach((p) => p.segments.forEach((s) => (s.selected = false)));
      this.mode = 'object';
      this.target = owner;
    }
    editor.emit('selection');
  },

  drag(e) {
    if (!this.mode) return;
    this.moved = true;
    if (this.mode === 'marquee') {
      overlayState.marquee = new paper.Rectangle(e.downPoint, e.point);
      drawOverlay();
    } else if (this.mode === 'points') {
      selectedSegments().forEach((s) => { s.point = s.point.add(e.delta); });
    } else if (this.mode === 'handle') {
      const s = this.segment;
      const other = this.which === 'handleIn' ? 'handleOut' : 'handleIn';
      s[this.which] = s[this.which].add(e.delta);
      if (this.keepSmooth && !e.modifiers.alt && !s[other].isZero()) {
        s[other] = s[this.which].normalize(-s[other].length);
      }
    } else if (this.mode === 'object') {
      this.target.translate(e.delta);
    }
    editor.emit('transform');
  },

  up(e) {
    if (this.mode === 'marquee') {
      const rect = overlayState.marquee;
      overlayState.marquee = null;
      if (rect) {
        const paths = [];
        editor.allTopLevelItems().forEach((top) => {
          const all = top instanceof paper.Path ? [top] : top.getItems({ class: paper.Path });
          all.forEach((p) => {
            if (!editor.isEditable(p)) return;
            const inside = p.segments.filter((s) => rect.contains(s.point));
            if (inside.length) { paths.push(p.parent instanceof paper.CompoundPath ? p.parent : p); inside.forEach((s) => (s.__sel = true)); }
          });
        });
        editor.select([...new Set([...editor.selection, ...paths])]);
        editablePaths().forEach((p) => p.segments.forEach((s) => { if (s.__sel) { s.selected = true; delete s.__sel; } }));
      }
      drawOverlay();
    } else if (this.moved) {
      history.commit(this.mode === 'handle' ? 'Edit handle' : 'Move points');
      // Restore paper selection markers after the history snapshot.
    }
    this.mode = null;
  },

  deleteSelectedPoints() {
    const segs = selectedSegments();
    if (!segs.length) return false;
    segs.forEach((s) => s.remove());
    editor.selection.forEach((it) => {
      if (it instanceof paper.Path && it.segments.length < 2) it.remove();
    });
    editor.pruneSelection();
    history.commit('Delete points');
    editor.emit('selection');
    return true;
  },

  nudge(dx, dy) {
    const segs = selectedSegments();
    if (!segs.length) return false;
    segs.forEach((s) => { s.point = s.point.add(new paper.Point(dx, dy)); });
    history.commit('Nudge points');
    return true;
  },

  activate() { editor.syncPaperSelection(); },
  deactivate() { editor.project.deselectAll(); overlayState.marquee = null; }
};
