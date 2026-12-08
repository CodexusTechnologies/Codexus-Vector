// Ruler guides: drag from a ruler to create, drag to move, drop on a ruler to delete.
import { editor, paper } from './editor.js';
import { history } from './document.js';
import { overlayState, drawOverlay } from './render.js';

export function guideAt(point) {
  if (!editor.settings.showGuides || editor.settings.lockGuides) return null;
  const tol = 4 / editor.zoom;
  return editor.doc.guides.find((g) => Math.abs((g.axis === 'x' ? point.x : point.y) - g.pos) <= tol) || null;
}

function projectPoint(ev) {
  const r = editor.canvas.getBoundingClientRect();
  return { p: editor.view.viewToProject(new paper.Point(ev.clientX - r.left, ev.clientY - r.top)), inside: ev.clientX >= r.left && ev.clientY >= r.top && ev.clientX <= r.right && ev.clientY <= r.bottom };
}

// Shared drag loop for new and existing guides.
export function dragGuide(guide, isNew, startEvent) {
  overlayState.activeGuide = guide;
  const move = (ev) => {
    const { p } = projectPoint(ev);
    let pos = guide.axis === 'x' ? p.x : p.y;
    if (editor.settings.snapToGrid) pos = Math.round(pos / editor.settings.gridSize) * editor.settings.gridSize;
    guide.pos = Math.round(pos * 100) / 100;
    drawOverlay();
    editor.emit('cursor', p);
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    overlayState.activeGuide = null;
    const { inside } = projectPoint(ev);
    if (!inside) {
      const i = editor.doc.guides.indexOf(guide);
      if (i >= 0) editor.doc.guides.splice(i, 1);
      if (!isNew) history.commit('Delete guide');
    } else {
      history.commit(isNew ? 'New guide' : 'Move guide');
    }
    drawOverlay();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  if (startEvent) move(startEvent);
}

export function initGuides(rulerH, rulerV) {
  const start = (axis) => (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    editor.settings.showGuides = true;
    const g = { axis, pos: 0 };
    editor.doc.guides.push(g);
    dragGuide(g, true, ev);
  };
  rulerH.addEventListener('pointerdown', start('y'));
  rulerV.addEventListener('pointerdown', start('x'));
  rulerH.style.cursor = 'ns-resize';
  rulerV.style.cursor = 'ew-resize';
}

export function addGuide(axis, pos) {
  editor.doc.guides.push({ axis, pos });
  history.commit('New guide');
  drawOverlay();
}
