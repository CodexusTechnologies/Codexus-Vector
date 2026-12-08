// Text tool with an in place editor that follows zoom and font settings.
import { editor, paper } from '../core/editor.js';
import { history } from '../core/document.js';
import { drawOverlay } from '../core/render.js';

let editing = null;

export function editText(item, isNew = false) {
  closeEditor(true);
  const ta = document.createElement('textarea');
  ta.className = 'text-editor';
  ta.value = isNew ? '' : item.content;
  ta.spellcheck = false;
  const z = editor.zoom;
  const b = item.bounds;
  const tl = editor.view.projectToView(isNew ? item.point.subtract(new paper.Point(0, item.fontSize * 0.8)) : b.topLeft);
  const color = item.fillColor ? item.fillColor.toCSS(true) : '#000000';
  Object.assign(ta.style, {
    left: `${tl.x}px`,
    top: `${tl.y}px`,
    fontFamily: item.fontFamily,
    fontWeight: item.fontWeight,
    fontSize: `${item.fontSize * z}px`,
    lineHeight: `${item.leading * z}px`,
    color,
    minWidth: `${Math.max(80, b.width * z + 40)}px`
  });
  editor.stage.appendChild(ta);
  const prevOpacity = item.opacity;
  item.opacity = 0;
  editing = { item, ta, isNew, prevOpacity };
  const autosize = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; ta.style.width = 'auto'; ta.style.width = Math.max(80, ta.scrollWidth + 8) + 'px'; };
  ta.addEventListener('input', autosize);
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { closeEditor(!isNew ? true : false); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) closeEditor(true);
  });
  ta.addEventListener('blur', () => closeEditor(true));
  setTimeout(() => { ta.focus(); ta.select(); autosize(); }, 0);
}

export function closeEditor(commit) {
  if (!editing) return;
  const { item, ta, isNew, prevOpacity } = editing;
  editing = null;
  const value = ta.value;
  ta.remove();
  item.opacity = prevOpacity;
  if (commit && value.trim()) {
    item.content = value;
    editor.select(item);
    history.commit(isNew ? 'Add text' : 'Edit text');
  } else if (isNew || !value.trim()) {
    item.remove();
    editor.clearSelection();
    if (!isNew) history.commit('Delete text');
  }
  drawOverlay();
}

export const textTool = {
  name: 'text',
  cursor: 'text',
  down(e) {
    if (editing) { closeEditor(true); return; }
    const hit = editor.project.hitTest(e.point, { fill: true, bounds: true, tolerance: 4 / editor.zoom, match: (h) => h.item instanceof paper.PointText && editor.isEditable(h.item) });
    if (hit) { editText(hit.item); return; }
    const layer = editor.drawingLayer();
    if (!layer) return;
    const s = editor.settings;
    const t = new paper.PointText({
      point: e.point.add(new paper.Point(0, s.fontSize * 0.8)),
      content: ' ',
      fontFamily: s.fontFamily,
      fontSize: s.fontSize,
      fontWeight: s.fontWeight,
      fillColor: s.fill || '#000000',
      insert: false
    });
    t.data.kind = 'Text';
    layer.addChild(t);
    editText(t, true);
  },
  deactivate() { closeEditor(true); }
};
