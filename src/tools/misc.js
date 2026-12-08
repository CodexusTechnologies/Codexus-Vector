// Navigation and utility tools: hand, zoom and eyedropper.
import { editor, paper, colorToHex } from '../core/editor.js';
import { history } from '../core/document.js';
import { overlayState, drawOverlay } from '../core/render.js';
import { hitItem } from './select.js';

export const handTool = { name: 'hand', cursor: 'grab' };

export const zoomTool = {
  name: 'zoom',
  cursor: 'zoom-in',
  down() { this.dragged = false; },
  drag(e) {
    this.dragged = true;
    overlayState.marquee = new paper.Rectangle(e.downPoint, e.point);
    drawOverlay();
  },
  up(e) {
    const rect = overlayState.marquee;
    overlayState.marquee = null;
    if (this.dragged && rect && rect.width * editor.zoom > 8) {
      const vs = editor.view.viewSize;
      editor.view.zoom = Math.min(64, Math.min(vs.width / rect.width, vs.height / rect.height));
      editor.view.center = rect.center;
      editor.viewChanged();
    } else {
      editor.zoomBy(e.modifiers.alt ? 1 / 1.5 : 1.5, e.viewPoint);
    }
    drawOverlay();
  }
};

export const eyedropperTool = {
  name: 'eyedropper',
  cursor: 'copy',
  down(e) {
    const src = hitItem(e.point, { deep: true });
    if (!src) return;
    const fill = src.fillColor ? src.fillColor.clone() : null;
    const stroke = src.strokeColor ? src.strokeColor.clone() : null;
    const targets = editor.selection.filter((t) => t !== src);
    if (targets.length) {
      targets.forEach((t) => {
        t.fillColor = fill;
        t.strokeColor = stroke;
        t.strokeWidth = src.strokeWidth;
      });
      history.commit('Eyedropper');
    }
    editor.settings.fill = colorToHex(fill);
    editor.settings.stroke = colorToHex(stroke);
    editor.settings.strokeWidth = src.strokeWidth || editor.settings.strokeWidth;
    editor.settings.fillType = fill ? (fill.type === 'gradient' ? (fill.gradient.radial ? 'radial' : 'linear') : 'solid') : 'none';
    editor.emit('settings');
    editor.emit('selection');
    editor.emit('toast', 'Style picked up');
  }
};
