// Right side panels: Properties, Layers, Swatches and Align.
import { editor, paper, colorToHex, kindOf, makeGradient, gradientStops } from '../core/editor.js';
import { BUNDLED_FAMILIES, SYSTEM_FAMILIES, primaryFamily } from '../core/fonts.js';
import { setEffect, DEFAULT_SHADOW, DEFAULT_GLOW } from '../core/effects.js';
import { history } from '../core/document.js';
import { run } from '../core/commands.js';
import { drawOverlay, renderUnder } from '../core/render.js';
import { el } from './dialogs.js';
import { icon } from './icons.js';

export const FONTS = [...BUNDLED_FAMILIES, ...SYSTEM_FAMILIES];
const BLEND = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
const DASHES = { Solid: null, Dashed: [12, 8], 'Short dash': [6, 6], Dotted: [0.01, 8], 'Dash dot': [14, 6, 0.01, 6] };

function section(title, iconName, ...content) {
  const head = el('button', { class: 'panel-head' }, el('span', { html: icon(iconName, 16) }), el('span', {}, title), el('span', { class: 'chev', html: icon('chevron', 14) }));
  const body = el('div', { class: 'panel-body' }, ...content);
  const wrap = el('section', { class: 'panel' }, head, body);
  const key = `cxv-panel-${title}`;
  try { if (localStorage.getItem(key) === 'closed') wrap.classList.add('collapsed'); } catch { /* ignore */ }
  head.addEventListener('click', () => {
    wrap.classList.toggle('collapsed');
    try { localStorage.setItem(key, wrap.classList.contains('collapsed') ? 'closed' : 'open'); } catch { /* ignore */ }
  });
  return wrap;
}

function applyLive(fn) {
  editor.selection.forEach(fn);
  drawOverlay();
  editor.project.view.update();
}
function applyCommit(fn, label) {
  if (fn) editor.selection.forEach(fn);
  history.commit(label);
  drawOverlay();
}

function numInput(value, onChange, attrs = {}) {
  const i = el('input', { type: 'number', value: Number.isFinite(value) ? Math.round(value * 100) / 100 : '', ...attrs });
  i.addEventListener('change', () => onChange(+i.value));
  return i;
}

function colorInput(value, onLive, onCommit) {
  const i = el('input', { type: 'color', value: value || '#000000' });
  i.addEventListener('input', () => onLive(i.value));
  i.addEventListener('change', () => onCommit(i.value));
  return i;
}

function segmented(options, value, onChange) {
  const wrap = el('div', { class: 'segmented' });
  options.forEach(([v, label]) => wrap.append(el('button', { class: v === value ? 'on' : '', onClick: () => onChange(v) }, label)));
  return wrap;
}

function fillTypeOf(color) {
  if (!color) return 'none';
  if (color.type === 'gradient') return color.gradient.radial ? 'radial' : 'linear';
  return 'solid';
}

function gradientInfo(color) {
  const stops = color.gradient.stops;
  const angle = color.destination && color.origin ? color.destination.subtract(color.origin).angle : 0;
  const list = stops.map((st, i) => [st.color.toCSS(true), st.offset ?? i / Math.max(1, stops.length - 1)]);
  return { from: list[0][0], to: list[list.length - 1][0], stops: list, angle: Math.round(angle) };
}

// Properties ---------------------------------------------------------------------------
function renderProperties(body) {
  body.innerHTML = '';
  const sel = editor.selection;
  const s = editor.settings;

  if (!sel.length) {
    const ab = editor.doc.artboard;
    body.append(
      el('div', { class: 'prop-caption' }, editor.doc.artboards.length > 1 ? `Artboard: ${ab.name}` : 'Document'),
      el('div', { class: 'grid2' },
        el('label', { class: 'mini' }, el('span', {}, 'W'), numInput(ab.width, (v) => { ab.width = Math.max(1, Math.round(v)); renderUnder(); history.commit('Artboard size'); editor.emit('doc'); }, { min: 1 })),
        el('label', { class: 'mini' }, el('span', {}, 'H'), numInput(ab.height, (v) => { ab.height = Math.max(1, Math.round(v)); renderUnder(); history.commit('Artboard size'); editor.emit('doc'); }, { min: 1 }))
      ),
      el('div', { class: 'prop-row' }, el('span', {}, 'Background'),
        colorInput(ab.background, (v) => { ab.background = v; ab.transparent = false; renderUnder(); }, () => history.commit('Background')),
        el('label', { class: 'opt-check' }, (() => { const c = el('input', { type: 'checkbox', checked: ab.transparent }); c.addEventListener('change', () => { ab.transparent = c.checked; renderUnder(); history.commit('Background'); }); return c; })(), el('span', {}, 'Transparent'))
      ),
      el('div', { class: 'prop-caption' }, 'Default style for new objects')
    );
    body.append(...styleControls(null));
    body.append(el('button', { class: 'btn btn-block', onClick: () => run('file.setup') }, 'Document setup…'));
    return;
  }

  const b = editor.selectionBounds();
  const first = sel[0];
  const kinds = [...new Set(sel.map(kindOf))];
  body.append(el('div', { class: 'prop-caption' }, sel.length === 1 ? kinds[0] : `${sel.length} objects`));

  const setBounds = (key, v) => {
    const cur = editor.selectionBounds();
    if (key === 'x') sel.forEach((it) => it.translate(new paper.Point(v - cur.x, 0)));
    if (key === 'y') sel.forEach((it) => it.translate(new paper.Point(0, v - cur.y)));
    if (key === 'w' && cur.width) sel.forEach((it) => it.scale(Math.max(0.01, v) / cur.width, 1, cur.topLeft));
    if (key === 'h' && cur.height) sel.forEach((it) => it.scale(1, Math.max(0.01, v) / cur.height, cur.topLeft));
    if (key === 'r' && v) sel.forEach((it) => it.rotate(v, cur.center));
    applyCommit(null, 'Transform');
    editor.emit('selection');
  };
  const tf = el('div', { class: 'grid2 transform' },
    el('label', { class: 'mini' }, el('span', {}, 'X'), numInput(b.x, (v) => setBounds('x', v), { 'data-k': 'x' })),
    el('label', { class: 'mini' }, el('span', {}, 'Y'), numInput(b.y, (v) => setBounds('y', v), { 'data-k': 'y' })),
    el('label', { class: 'mini' }, el('span', {}, 'W'), numInput(b.width, (v) => setBounds('w', v), { 'data-k': 'w', min: 0 })),
    el('label', { class: 'mini' }, el('span', {}, 'H'), numInput(b.height, (v) => setBounds('h', v), { 'data-k': 'h', min: 0 })),
    el('label', { class: 'mini' }, el('span', {}, '↻'), numInput(0, (v) => setBounds('r', v), { title: 'Rotate by degrees', step: 15 })),
    el('div', { class: 'mini-actions' },
      el('button', { class: 'icon-btn', title: 'Flip horizontal', html: icon('flipH', 16), onClick: () => run('object.flipH') }),
      el('button', { class: 'icon-btn', title: 'Flip vertical', html: icon('flipV', 16), onClick: () => run('object.flipV') }),
      el('button', { class: 'icon-btn', title: 'Rotate 90°', html: icon('rotate', 16), onClick: () => run('object.rotateCW') }))
  );
  body.append(tf);
  body.append(...styleControls(first));

  if (sel.every((it) => it instanceof paper.PointText)) {
    const cur = primaryFamily(first.fontFamily);
    const fontSel = el('select', {},
      el('optgroup', { label: 'Bundled (exact on every device)' }, ...BUNDLED_FAMILIES.map((f) => el('option', { value: f, selected: f === cur, style: `font-family:'${f}'` }, f))),
      el('optgroup', { label: 'System fonts' }, ...SYSTEM_FAMILIES.map((f) => el('option', { value: f, selected: f === cur }, f))));
    if (!FONTS.includes(cur)) fontSel.prepend(el('option', { value: first.fontFamily, selected: true }, cur));
    fontSel.addEventListener('change', () => { s.fontFamily = fontSel.value; applyCommit((it) => { it.fontFamily = fontSel.value; }, 'Font'); });
    const weight = el('select', {}, ...['300', '400', '500', '600', '700', '800', '900'].map((w) => el('option', { value: w, selected: String(first.fontWeight) === w || (first.fontWeight === 'normal' && w === '400') || (first.fontWeight === 'bold' && w === '700') }, ({ 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' })[w])));
    weight.addEventListener('change', () => { s.fontWeight = weight.value; applyCommit((it) => { it.fontWeight = weight.value; }, 'Font weight'); });
    const content = el('textarea', { rows: 2 }, first.content);
    content.addEventListener('change', () => applyCommit((it) => { it.content = content.value; }, 'Edit text'));
    body.append(
      el('div', { class: 'prop-caption' }, 'Typography'),
      el('div', { class: 'prop-row' }, el('span', {}, 'Font'), fontSel),
      el('div', { class: 'prop-row' }, el('span', {}, 'Weight'), weight),
      el('div', { class: 'prop-row' }, el('span', {}, 'Size'), numInput(first.fontSize, (v) => { s.fontSize = v; applyCommit((it) => { it.fontSize = Math.max(1, v); }, 'Font size'); }, { min: 1 })),
      el('div', { class: 'prop-row' }, el('span', {}, 'Leading'), numInput(first.leading, (v) => applyCommit((it) => { it.leading = Math.max(1, v); }, 'Leading'), { min: 1 })),
      el('div', { class: 'prop-row' }, el('span', {}, 'Align'), segmented([['left', 'Left'], ['center', 'Center'], ['right', 'Right']], first.justification, (v) => { applyCommit((it) => { const bx = it.bounds; it.justification = v; it.position = bx.center; }, 'Text align'); editor.emit('selection'); })),
      el('div', { class: 'prop-row col' }, el('span', {}, 'Content'), content)
    );
  }

  body.append(el('div', { class: 'prop-caption' }, 'Quick actions'),
    el('div', { class: 'quick' },
      ...[['unite', 'path.unite', 'Unite'], ['subtract', 'path.subtract', 'Subtract'], ['intersect', 'path.intersect', 'Intersect'], ['exclude', 'path.exclude', 'Exclude'], ['group', 'object.group', 'Group'], ['layers', 'object.ungroup', 'Ungroup']]
        .map(([ic, cmd, label]) => el('button', { class: 'icon-btn', title: label, html: icon(ic, 18), onClick: () => run(cmd) }))));
}

// Fill, stroke and appearance. With no item it edits the defaults for new objects.
function styleControls(item) {
  const s = editor.settings;
  const out = [];
  const fillColor = item ? item.fillColor : null;
  const ft = item ? fillTypeOf(fillColor) : s.fillType;
  const g = item && fillColor && fillColor.type === 'gradient' ? gradientInfo(fillColor) : { ...s.gradient };
  const solid = item ? (colorToHex(fillColor) || s.fill || '#ffa72a') : (s.fill || '#ffa72a');

  const setFillType = (type) => {
    s.fillType = type;
    if (!item) { editor.emit('settings'); editor.emit('selection'); return; }
    applyCommit((it) => {
      if (type === 'none') it.fillColor = null;
      else if (type === 'solid') it.fillColor = solid;
      else it.fillColor = makeGradient(it.bounds, g, type === 'radial');
    }, 'Fill type');
    editor.emit('selection');
  };
  out.push(el('div', { class: 'prop-caption' }, 'Fill'));
  out.push(segmented([['none', 'None'], ['solid', 'Solid'], ['linear', 'Linear'], ['radial', 'Radial']], ft, setFillType));
  if (ft === 'solid') {
    const hex = el('input', { class: 'hex', value: solid });
    const ci = colorInput(solid, (v) => { hex.value = v; s.fill = v; if (item) applyLive((it) => { it.fillColor = v; }); }, (v) => { s.fill = v; if (item) applyCommit(null, 'Fill color'); editor.emit('settings'); });
    hex.addEventListener('change', () => { const v = normalizeHex(hex.value); if (!v) return; ci.value = v; s.fill = v; if (item) applyCommit((it) => { it.fillColor = v; }, 'Fill color'); editor.emit('settings'); });
    out.push(el('div', { class: 'prop-row' }, el('span', {}, 'Color'), ci, hex));
  } else if (ft === 'linear' || ft === 'radial') {
    g.stops = gradientStops(g).map((x) => [...x]);
    const apply = (live) => {
      g.from = g.stops[0][0]; g.to = g.stops[g.stops.length - 1][0];
      s.gradient = { ...g, stops: g.stops.map((x) => [...x]) };
      const fn = (it) => { it.fillColor = makeGradient(it.bounds, g, ft === 'radial'); };
      if (item) { if (live) applyLive(fn); else applyCommit(fn, 'Gradient'); }
      if (!live) editor.emit('settings');
    };
    const preview = el('div', { class: 'grad-preview' });
    const css = () => gradientStops(g).map(([c, o]) => `${c} ${Math.round(o * 100)}%`).join(', ');
    const paint = () => { preview.style.background = ft === 'radial' ? `radial-gradient(circle, ${css()})` : `linear-gradient(90deg, ${css()})`; };
    paint();
    out.push(preview);
    const list = el('div', { class: 'grad-stops' });
    const renderStops = () => {
      list.innerHTML = '';
      g.stops.forEach((st, i) => {
        const pos = el('input', { type: 'range', min: 0, max: 100, value: Math.round(st[1] * 100), title: 'Position' });
        pos.addEventListener('input', () => { st[1] = +pos.value / 100; paint(); apply(true); });
        pos.addEventListener('change', () => apply(false));
        list.append(el('div', { class: 'prop-row stop-row' },
          colorInput(st[0], (v) => { st[0] = v; paint(); apply(true); }, () => apply(false)),
          pos,
          el('button', { class: 'icon-btn', title: 'Remove stop', disabled: g.stops.length <= 2, html: icon('close', 14), onClick: () => { g.stops.splice(i, 1); renderStops(); paint(); apply(false); } })));
      });
    };
    renderStops();
    out.push(list);
    out.push(el('div', { class: 'prop-row' },
      el('button', { class: 'btn btn-small', onClick: () => { const st = gradientStops(g); const mid = [st[Math.floor(st.length / 2)][0], 0.5]; g.stops.push(mid); g.stops.sort((a, b) => a[1] - b[1]); renderStops(); paint(); apply(false); } }, 'Add stop'),
      el('button', { class: 'icon-btn', title: 'Reverse gradient', html: icon('swap', 16), onClick: () => { g.stops = g.stops.map(([c, o]) => [c, 1 - o]).reverse(); renderStops(); paint(); apply(false); } }),
      el('span', { class: 'muted' }, 'G tool drags direction')));
    if (ft === 'linear') {
      const range = el('input', { type: 'range', min: -180, max: 180, value: g.angle });
      range.addEventListener('input', () => { g.angle = +range.value; paint(); apply(true); });
      range.addEventListener('change', () => apply(false));
      out.push(el('div', { class: 'prop-row' }, el('span', {}, 'Angle'), range));
    }
  }

  // Stroke
  const strokeHex = item ? colorToHex(item.strokeColor) : s.stroke;
  const width = item ? (item.strokeWidth ?? 0) : s.strokeWidth;
  out.push(el('div', { class: 'prop-caption' }, 'Stroke'));
  const noneBtn = el('button', { class: `icon-btn ${strokeHex ? '' : 'on'}`, title: 'No stroke', html: icon('none', 16), onClick: () => {
    s.stroke = strokeHex ? null : (s.stroke || '#1f2236');
    if (item) applyCommit((it) => { it.strokeColor = s.stroke; if (s.stroke && !it.strokeWidth) it.strokeWidth = s.strokeWidth || 2; }, 'Stroke');
    editor.emit('settings'); editor.emit('selection');
  } });
  const strokeColor = colorInput(strokeHex || '#1f2236', (v) => { s.stroke = v; if (item) applyLive((it) => { it.strokeColor = v; if (!it.strokeWidth) it.strokeWidth = s.strokeWidth || 2; }); }, () => { if (item) applyCommit(null, 'Stroke color'); editor.emit('settings'); });
  out.push(el('div', { class: 'prop-row' }, el('span', {}, 'Color'), strokeColor, noneBtn,
    el('span', {}, 'Width'), numInput(width, (v) => { s.strokeWidth = Math.max(0, v); if (item) applyCommit((it) => { it.strokeWidth = Math.max(0, v); }, 'Stroke width'); }, { min: 0, step: 0.5, class: 'w-narrow' })));
  if (item) {
    const cap = el('select', {}, ...['butt', 'round', 'square'].map((c) => el('option', { value: c, selected: item.strokeCap === c }, c[0].toUpperCase() + c.slice(1))));
    cap.addEventListener('change', () => applyCommit((it) => { it.strokeCap = cap.value; }, 'Stroke cap'));
    const join = el('select', {}, ...['miter', 'round', 'bevel'].map((c) => el('option', { value: c, selected: item.strokeJoin === c }, c[0].toUpperCase() + c.slice(1))));
    join.addEventListener('change', () => applyCommit((it) => { it.strokeJoin = join.value; }, 'Stroke join'));
    const curDash = JSON.stringify(item.dashArray && item.dashArray.length ? item.dashArray : null);
    const dash = el('select', {}, ...Object.entries(DASHES).map(([k, v]) => el('option', { value: k, selected: JSON.stringify(v) === curDash }, k)));
    dash.addEventListener('change', () => applyCommit((it) => {
      const d = DASHES[dash.value];
      it.dashArray = d ? d.map((x) => (x < 0.1 ? x : x * Math.max(1, (it.strokeWidth || 1) / 2))) : [];
      if (dash.value === 'Dotted' || dash.value === 'Dash dot') it.strokeCap = 'round';
    }, 'Dash'));
    out.push(el('div', { class: 'prop-row' }, el('span', {}, 'Cap'), cap, el('span', {}, 'Join'), join));
    out.push(el('div', { class: 'prop-row' }, el('span', {}, 'Dash'), dash));

    out.push(el('div', { class: 'prop-caption' }, 'Appearance'));
    const op = el('input', { type: 'range', min: 0, max: 100, value: Math.round(item.opacity * 100) });
    const opv = el('span', { class: 'val' }, `${Math.round(item.opacity * 100)}%`);
    op.addEventListener('input', () => { opv.textContent = `${op.value}%`; applyLive((it) => { it.opacity = op.value / 100; }); });
    op.addEventListener('change', () => applyCommit(null, 'Opacity'));
    out.push(el('div', { class: 'prop-row' }, el('span', {}, 'Opacity'), op, opv));
    const blend = el('select', {}, ...BLEND.map((m) => el('option', { value: m, selected: item.blendMode === m }, m.replace('-', ' '))));
    blend.addEventListener('change', () => applyCommit((it) => { it.blendMode = blend.value; }, 'Blend mode'));
    out.push(el('div', { class: 'prop-row' }, el('span', {}, 'Blend'), blend));

    out.push(el('div', { class: 'prop-caption' }, 'Effects'));
    const fx = (item.data && item.data.effects) || {};
    const fxRow = (kind, label, defaults, cmd) => {
      const on = !!(fx[kind] && fx[kind].enabled);
      const box = el('input', { type: 'checkbox', checked: on });
      box.addEventListener('change', () => applyCommit((it) => setEffect(it, kind, box.checked ? { ...((it.data.effects && it.data.effects[kind]) || defaults), enabled: true } : null), label));
      return el('div', { class: 'prop-row' }, el('label', { class: 'opt-check' }, box, el('span', {}, label)), el('span', { class: 'spacer' }), el('button', { class: 'btn btn-small', onClick: () => run(cmd) }, 'Edit'));
    };
    out.push(fxRow('shadow', 'Drop shadow', DEFAULT_SHADOW, 'effect.shadow'));
    out.push(fxRow('glow', 'Outer glow', DEFAULT_GLOW, 'effect.glow'));
  }
  return out;
}

function normalizeHex(v) {
  let h = String(v).trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(h) ? `#${h.toLowerCase()}` : null;
}

// Layers -------------------------------------------------------------------------------
const expanded = new Set();
function renderLayers(body) {
  // Never wipe a rename that is in progress.
  if (body.querySelector('.rename')) return;
  body.innerHTML = '';
  const list = el('div', { class: 'layer-list' });
  const layers = editor.userLayers().slice().reverse();
  const active = editor.activeLayer;
  layers.forEach((layer) => {
    const isOpen = expanded.has(layer.id);
    const row = el('div', { class: `layer-row ${layer === active ? 'active' : ''}` },
      el('button', { class: `caret ${isOpen ? 'open' : ''}`, html: icon('chevron', 12), title: 'Show objects', onClick: (e) => { e.stopPropagation(); isOpen ? expanded.delete(layer.id) : expanded.add(layer.id); renderLayers(body); } }),
      el('span', { class: 'layer-dot', style: `background:${layer.data.color || '#ffa72a'}` }),
      nameEditor(layer.name, (v) => { layer.name = v; history.commit('Rename layer'); editor.emit('layers'); }, `layer-${editor.userLayers().indexOf(layer)}`),
      el('span', { class: 'count' }, String(layer.children.length)),
      el('button', { class: 'icon-btn', title: layer.visible ? 'Hide layer' : 'Show layer', html: icon(layer.visible ? 'eye' : 'eyeOff', 15), onClick: (e) => { e.stopPropagation(); layer.visible = !layer.visible; editor.pruneSelection(); history.commit('Layer visibility'); editor.emit('layers'); editor.emit('selection'); } }),
      el('button', { class: 'icon-btn', title: layer.locked ? 'Unlock layer' : 'Lock layer', html: icon(layer.locked ? 'lock' : 'unlock', 15), onClick: (e) => { e.stopPropagation(); layer.locked = !layer.locked; if (layer.locked) editor.select(editor.selection.filter((it) => it.layer !== layer)); history.commit('Layer lock'); editor.emit('layers'); } })
    );
    row.addEventListener('click', () => { layer.activate(); editor.emit('layers'); });
    list.append(row);
    if (isOpen) {
      layer.children.slice().reverse().slice(0, 200).forEach((item) => {
        const selected = editor.selection.includes(item);
        const r = el('div', { class: `item-row ${selected ? 'selected' : ''}` },
          el('span', { class: 'thumb', style: `background:${colorToHex(item.fillColor) || 'transparent'};border-color:${colorToHex(item.strokeColor) || 'var(--line)'}` }),
          nameEditor(item.name || kindOf(item), (v) => { item.name = v; history.commit('Rename object'); editor.emit('layers'); }, `item-${item.id}`),
          el('button', { class: 'icon-btn', title: 'Visibility', html: icon(item.visible ? 'eye' : 'eyeOff', 14), onClick: (e) => { e.stopPropagation(); item.visible = !item.visible; editor.pruneSelection(); history.commit('Visibility'); editor.emit('layers'); } }),
          el('button', { class: 'icon-btn', title: 'Lock', html: icon(item.locked ? 'lock' : 'unlock', 14), onClick: (e) => { e.stopPropagation(); item.locked = !item.locked; editor.select(editor.selection.filter((x) => x !== item)); history.commit('Lock'); editor.emit('layers'); } })
        );
        r.addEventListener('click', (e) => {
          if (!editor.isEditable(item)) return;
          layer.activate();
          if (editor.toolName !== 'select' && editor.toolName !== 'direct') run('tool.select');
          editor.select(item, { add: e.shiftKey });
        });
        list.append(r);
      });
    }
  });
  const moveLayer = (dir) => {
    const l = editor.activeLayer;
    const ls = editor.userLayers();
    const i = ls.indexOf(l);
    const j = i + dir;
    if (j < 0 || j >= ls.length) return;
    if (dir > 0) l.insertAbove(ls[j]); else l.insertBelow(ls[j]);
    editor.overlay.bringToFront();
    history.commit('Reorder layers');
    editor.emit('layers');
  };
  body.append(list, el('div', { class: 'panel-actions' },
    el('button', { class: 'icon-btn', title: 'New layer', html: icon('plus', 16), onClick: () => run('layer.new') }),
    el('button', { class: 'icon-btn', title: 'Move layer up', html: icon('up', 16), onClick: () => moveLayer(1) }),
    el('button', { class: 'icon-btn', title: 'Move layer down', html: icon('down', 16), onClick: () => moveLayer(-1) }),
    el('button', { class: 'icon-btn', title: 'Move selection to this layer', html: icon('layers', 16), onClick: () => run('layer.moveSelection') }),
    el('span', { class: 'spacer' }),
    el('button', { class: 'icon-btn', title: 'Delete layer', html: icon('trash', 16), onClick: () => run('layer.delete') })
  ));
}

// Rows re-render on click, so double clicks are detected by time and row key instead of the dblclick event.
let lastNameClick = { key: null, time: 0 };
function nameEditor(name, onRename, key = name) {
  const span = el('span', { class: 'name', title: 'Double click to rename' }, name);
  span.addEventListener('click', (e) => {
    const now = performance.now();
    const isDouble = lastNameClick.key === key && now - lastNameClick.time < 450;
    lastNameClick = { key, time: isDouble ? 0 : now };
    if (!isDouble) return;
    e.stopPropagation();
    const input = el('input', { class: 'rename', value: name });
    span.replaceWith(input);
    input.focus(); input.select();
    let finished = false;
    const done = (ok) => {
      if (finished) return;
      finished = true;
      const v = input.value.trim();
      input.replaceWith(span);
      if (ok && v && v !== name) onRename(v);
    };
    input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
    input.addEventListener('blur', () => done(true));
  });
  return span;
}

// Swatches -----------------------------------------------------------------------------
function renderSwatches(body) {
  body.innerHTML = '';
  const grid = el('div', { class: 'swatches' });
  editor.doc.swatches.forEach((c, i) => {
    const sw = el('button', { class: 'swatch', style: `background:${c}`, title: `${c}. Click for fill, Shift click for stroke, Alt click to remove.` });
    sw.addEventListener('click', (e) => {
      if (e.altKey) { editor.doc.swatches.splice(i, 1); history.commit('Remove swatch'); renderSwatches(body); return; }
      const s = editor.settings;
      if (e.shiftKey) {
        s.stroke = c;
        if (editor.selection.length) applyCommit((it) => { it.strokeColor = c; if (!it.strokeWidth) it.strokeWidth = s.strokeWidth || 2; }, 'Stroke swatch');
      } else {
        s.fill = c; s.fillType = 'solid';
        if (editor.selection.length) applyCommit((it) => { it.fillColor = c; }, 'Fill swatch');
      }
      editor.emit('settings'); editor.emit('selection');
    });
    grid.append(sw);
  });
  grid.append(el('button', { class: 'swatch add', title: 'Add current fill color', html: icon('plus', 14), onClick: () => {
    const c = editor.settings.fill;
    if (c && !editor.doc.swatches.includes(c)) { editor.doc.swatches.push(c); history.commit('Add swatch'); renderSwatches(body); }
  } }));
  body.append(grid, el('p', { class: 'hint' }, 'Click sets fill. Shift click sets stroke. Alt click removes.'));
}

// Artboards ------------------------------------------------------------------------------
function renderArtboards(body) {
  if (body.querySelector('.rename')) return;
  body.innerHTML = '';
  const list = el('div', { class: 'layer-list' });
  editor.doc.artboards.forEach((ab, i) => {
    const row = el('div', { class: `layer-row ${i === editor.doc.activeArtboard ? 'active' : ''}` },
      el('span', { class: 'count' }, String(i + 1)),
      nameEditor(ab.name, (v) => { ab.name = v; history.commit('Rename artboard'); editor.emit('artboards'); renderUnder(); }, `ab-${i}`),
      el('span', { class: 'count' }, `${ab.width} × ${ab.height}`));
    row.addEventListener('click', () => { editor.setActiveArtboard(i); editor.fitArtboard(); renderUnder(); renderArtboards(body); });
    list.append(row);
  });
  body.append(list, el('div', { class: 'panel-actions' },
    el('button', { class: 'icon-btn', title: 'New artboard', html: icon('plus', 16), onClick: () => run('artboard.new') }),
    el('button', { class: 'icon-btn', title: 'Duplicate artboard with artwork', html: icon('copy', 16), onClick: () => run('artboard.duplicate') }),
    el('button', { class: 'icon-btn', title: 'Artboard options', html: icon('sliders', 16), onClick: () => run('artboard.options') }),
    el('button', { class: 'icon-btn', title: 'Artboard tool (Shift+O)', html: icon('artboard', 16), onClick: () => run('tool.artboard') }),
    el('span', { class: 'spacer' }),
    el('button', { class: 'icon-btn', title: 'Delete artboard', html: icon('trash', 16), onClick: () => run('artboard.delete') })));
}

// Align ---------------------------------------------------------------------------------
function renderAlign(body) {
  const b = (ic, cmd, title) => el('button', { class: 'icon-btn', title, html: icon(ic, 18), onClick: () => run(cmd) });
  body.append(
    el('div', { class: 'align-row' }, b('alignLeft', 'align.left', 'Align left'), b('alignHCenter', 'align.hcenter', 'Align horizontal centers'), b('alignRight', 'align.right', 'Align right'),
      b('alignTop', 'align.top', 'Align top'), b('alignVCenter', 'align.vcenter', 'Align vertical centers'), b('alignBottom', 'align.bottom', 'Align bottom')),
    el('div', { class: 'align-row' }, b('distH', 'align.distH', 'Distribute horizontal centers'), b('distV', 'align.distV', 'Distribute vertical centers'),
      el('button', { class: 'btn btn-small', onClick: () => run('align.spaceH') }, 'Space H'), el('button', { class: 'btn btn-small', onClick: () => run('align.spaceV') }, 'Space V')),
    el('p', { class: 'hint' }, 'One object aligns to the artboard. Several objects align to each other.')
  );
}

export function buildPanels(container) {
  const props = el('div');
  const layers = el('div');
  const swatches = el('div');
  const boards = el('div');
  const align = el('div');
  container.append(
    el('div', { class: 'sheet-handle', onClick: () => document.body.classList.remove('sheet-open') }),
    section('Properties', 'sliders', props),
    section('Align', 'alignHCenter', align),
    section('Layers', 'layers', layers),
    section('Artboards', 'board', boards),
    section('Swatches', 'palette', swatches)
  );
  renderAlign(align);
  let pending = 0;
  const refresh = () => { if (pending) return; pending = requestAnimationFrame(() => { pending = 0; renderProperties(props); renderLayers(layers); }); };
  editor.on('selection', refresh);
  editor.on('settings', () => { if (!editor.selection.length) refresh(); });
  editor.on('layers', refresh);
  editor.on('history', refresh);
  editor.on('doc', () => { refresh(); renderSwatches(swatches); });
  // Cheap live update of the transform fields while dragging.
  editor.on('transform', () => {
    const b = editor.selectionBounds();
    if (!b) return;
    const map = { x: b.x, y: b.y, w: b.width, h: b.height };
    props.querySelectorAll('.transform input[data-k]').forEach((i) => { i.value = Math.round(map[i.dataset.k] * 100) / 100; });
  });
  refresh();
  renderSwatches(swatches);
  renderArtboards(boards);
  editor.on('artboards', () => renderArtboards(boards));
  editor.on('history', () => renderArtboards(boards));
}
