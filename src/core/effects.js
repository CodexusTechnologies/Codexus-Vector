// Live effects: drop shadow and outer glow. Stored in item.data.effects so they
// survive save, undo and copy, rendered on canvas with zoom correct shadows,
// and exported to SVG (and therefore PNG and JPG) as SVG filters.
import { editor, paper } from './editor.js';

export const DEFAULT_SHADOW = { enabled: true, color: '#000000', opacity: 0.35, x: 6, y: 8, blur: 14 };
export const DEFAULT_GLOW = { enabled: true, color: '#ffa72a', opacity: 0.8, x: 0, y: 0, blur: 24 };

function shadowOf(item) {
  const fx = item.data && item.data.effects;
  if (!fx) return null;
  if (fx.shadow && fx.shadow.enabled) return fx.shadow;
  if (fx.glow && fx.glow.enabled) return fx.glow;
  return null;
}

function apply(item) {
  const sh = shadowOf(item);
  const targets = item instanceof paper.Group ? item.getItems({ match: (c) => !(c instanceof paper.Group) }) : [item];
  const ratio = (editor.view.pixelRatio || 1) * editor.zoom;
  targets.forEach((t) => {
    if (!sh) { t.shadowColor = null; t.shadowBlur = 0; t.shadowOffset = new paper.Point(0, 0); return; }
    const c = new paper.Color(sh.color);
    c.alpha = sh.opacity;
    t.shadowColor = c;
    t.shadowBlur = sh.blur * ratio;
    t.shadowOffset = new paper.Point(sh.x * ratio, sh.y * ratio);
  });
}

export function refreshEffects() {
  if (!editor.project) return;
  editor.userLayers().forEach((l) => l.getItems({ match: (i) => i.data && i.data.effects }).forEach(apply));
}

export function setEffect(item, kind, value) {
  const fx = { ...(item.data.effects || {}) };
  if (value) fx[kind] = value; else delete fx[kind];
  if (kind === 'shadow' && value) delete fx.glow;
  if (kind === 'glow' && value) delete fx.shadow;
  item.data.effects = Object.keys(fx).length ? fx : undefined;
  if (!item.data.effects) delete item.data.effects;
  apply(item);
}

// Turn effect metadata on exported SVG nodes into SVG filters.
export function svgEffects(svg) {
  const NS = 'http://www.w3.org/2000/svg';
  let defs = svg.querySelector('defs');
  let n = 0;
  svg.querySelectorAll('[data-paper-data]').forEach((node) => {
    let data;
    try { data = JSON.parse(node.getAttribute('data-paper-data')); } catch { return; }
    const fx = data && data.effects;
    const sh = fx && ((fx.shadow && fx.shadow.enabled && fx.shadow) || (fx.glow && fx.glow.enabled && fx.glow));
    if (!sh) return;
    if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
    const id = `cxv-fx-${++n}`;
    const f = document.createElementNS(NS, 'filter');
    f.setAttribute('id', id);
    f.setAttribute('x', '-50%'); f.setAttribute('y', '-50%');
    f.setAttribute('width', '200%'); f.setAttribute('height', '200%');
    f.setAttribute('color-interpolation-filters', 'sRGB');
    const ds = document.createElementNS(NS, 'feDropShadow');
    ds.setAttribute('dx', sh.x); ds.setAttribute('dy', sh.y);
    ds.setAttribute('stdDeviation', sh.blur / 2);
    ds.setAttribute('flood-color', sh.color);
    ds.setAttribute('flood-opacity', sh.opacity);
    f.appendChild(ds);
    defs.appendChild(f);
    node.setAttribute('filter', `url(#${id})`);
  });
}

export function initEffects() {
  editor.on('view', refreshEffects);
  editor.on('effects', refreshEffects);
}
