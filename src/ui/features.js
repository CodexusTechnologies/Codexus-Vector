// Professional feature commands: effects, distortions, warps, offset path,
// round corners, blends, repeats, transform each, image trace, type tools,
// artboards and guides. Each registers with the command registry so it is
// available from menus, shortcuts and the command palette.
import { editor, paper, sortByZ } from '../core/editor.js';
import { history } from '../core/document.js';
import { register } from '../core/commands.js';
import { drawOverlay, renderUnder } from '../core/render.js';
import { setEffect, DEFAULT_SHADOW, DEFAULT_GLOW, refreshEffects } from '../core/effects.js';
import { outlineAllText, textAlongPath } from '../core/fonts.js';
import * as geo from '../core/geometry.js';
import { deleteArtboard, artboardOptions, reflect } from '../tools/advanced.js';
import { addGuide } from '../core/guides.js';
import { openDialog, el } from './dialogs.js';
import ImageTracer from 'imagetracerjs';

const sel = () => editor.selection;
const hasSel = () => editor.selection.length > 0;
const has2 = () => editor.selection.length > 1;
const isPathLike = (it) => it instanceof paper.Path || it instanceof paper.CompoundPath;

function commitSel(label) { editor.pruneSelection(); history.commit(label); editor.emit('selection'); drawOverlay(); }

// A parameter dialog with live preview on the current selection.
function paramDialog({ title, fields, apply, preview = true, label, finish }) {
  const items = [...sel()];
  const originals = items.map((it) => it.exportJSON({ asString: false }));
  const inputs = {};
  const created = [];
  const track = (arr) => { (Array.isArray(arr) ? arr : [arr]).forEach((x) => x && created.push(x)); return arr; };
  const restore = () => {
    created.splice(0).forEach((c) => c.remove());
    items.forEach((it, i) => { if (!it.isInserted()) return; it.importJSON(originals[i]); });
  };
  const values = () => Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.type === 'checkbox' ? i.checked : i.type === 'number' || i.type === 'range' ? +i.value : i.value]));
  const run = () => { restore(); apply(items, values(), track); refreshEffects(); drawOverlay(); editor.view.update(); };
  const rows = fields.map((f) => {
    let input;
    if (f.type === 'select') input = el('select', {}, ...f.options.map(([v, t]) => el('option', { value: v, selected: v === f.value }, t)));
    else if (f.type === 'checkbox') input = el('input', { type: 'checkbox', checked: !!f.value });
    else if (f.type === 'color') input = el('input', { type: 'color', value: f.value });
    else input = el('input', { type: f.type || 'number', value: f.value, min: f.min, max: f.max, step: f.step || 1 });
    inputs[f.key] = input;
    const out = f.type === 'range' ? el('span', { class: 'val' }, String(f.value)) : null;
    input.addEventListener(f.type === 'checkbox' || f.type === 'select' ? 'change' : 'input', () => { if (out) out.textContent = input.value; if (previewBox.checked) run(); });
    return f.type === 'checkbox'
      ? el('label', { class: 'field field-check' }, input, el('span', {}, f.label))
      : el('label', { class: 'field' }, el('span', {}, f.label), f.type === 'range' ? el('div', { class: 'prop-row' }, input, out) : input);
  });
  const previewBox = el('input', { type: 'checkbox', checked: preview });
  previewBox.addEventListener('change', () => { if (previewBox.checked) run(); else { restore(); refreshEffects(); drawOverlay(); } });
  let done = false;
  const dlg = openDialog({
    title,
    body: [...rows, el('label', { class: 'field field-check' }, previewBox, el('span', {}, 'Preview'))],
    buttons: [
      { label: 'Cancel', onClick: () => { done = true; restore(); refreshEffects(); drawOverlay(); } },
      { label: 'Apply', primary: true, onClick: () => { done = true; run(); if (finish) finish(values()); commitSel(label || title); } }
    ]
  });
  const obs = new MutationObserver(() => { if (!dlg.modal.isConnected) { obs.disconnect(); if (!done) { restore(); refreshEffects(); drawOverlay(); } } });
  obs.observe(document.body, { childList: true });
  if (preview) run();
}

const needSel = (fn) => () => { if (!hasSel()) { editor.emit('toast', 'Select objects first'); return; } fn(); };

// Effects ------------------------------------------------------------------------------
function effectDialog(kind) {
  const base = (sel()[0] && sel()[0].data.effects && sel()[0].data.effects[kind]) || (kind === 'shadow' ? DEFAULT_SHADOW : DEFAULT_GLOW);
  paramDialog({
    title: kind === 'shadow' ? 'Drop shadow' : 'Outer glow',
    fields: [
      { key: 'color', label: 'Color', type: 'color', value: base.color },
      { key: 'opacity', label: 'Opacity %', type: 'range', min: 0, max: 100, value: Math.round(base.opacity * 100) },
      ...(kind === 'shadow' ? [{ key: 'x', label: 'X offset', value: base.x }, { key: 'y', label: 'Y offset', value: base.y }] : []),
      { key: 'blur', label: 'Blur', type: 'range', min: 0, max: 120, value: base.blur }
    ],
    apply: (items, v) => items.forEach((it) => setEffect(it, kind, { enabled: true, color: v.color, opacity: v.opacity / 100, x: v.x || 0, y: v.y || 0, blur: v.blur }))
  });
}
register('effect.shadow', { label: 'Drop shadow…', enabled: hasSel, run: needSel(() => effectDialog('shadow')) });
register('effect.glow', { label: 'Outer glow…', enabled: hasSel, run: needSel(() => effectDialog('glow')) });
register('effect.clear', { label: 'Remove effects', enabled: hasSel, run: () => { sel().forEach((it) => { setEffect(it, 'shadow', null); setEffect(it, 'glow', null); }); commitSel('Remove effects'); } });

const pathTargets = (items) => items;
register('effect.pucker', { label: 'Pucker and bloat…', enabled: hasSel, run: needSel(() => paramDialog({ title: 'Pucker and bloat', fields: [{ key: 'amount', label: 'Amount (negative puckers, positive bloats)', type: 'range', min: -100, max: 100, value: 40 }], apply: (items, v) => pathTargets(items).forEach((it) => geo.puckerBloat(it, v.amount)) })) });
register('effect.roughen', { label: 'Roughen…', enabled: hasSel, run: needSel(() => paramDialog({ title: 'Roughen', fields: [{ key: 'size', label: 'Size', type: 'range', min: 0, max: 60, value: 6 }, { key: 'detail', label: 'Detail', type: 'range', min: 1, max: 100, value: 20 }, { key: 'smooth', label: 'Smooth points', type: 'checkbox', value: false }, { key: 'seed', label: 'Variation', type: 'range', min: 1, max: 999, value: 7 }], apply: (items, v) => items.forEach((it) => geo.roughen(it, v.size, v.detail, v.smooth, v.seed)) })) });
register('effect.zigzag', { label: 'Zig zag…', enabled: hasSel, run: needSel(() => paramDialog({ title: 'Zig zag', fields: [{ key: 'size', label: 'Size', type: 'range', min: 0, max: 60, value: 8 }, { key: 'ridges', label: 'Ridges per segment', type: 'range', min: 1, max: 40, value: 6 }, { key: 'smooth', label: 'Smooth waves', type: 'checkbox', value: false }], apply: (items, v) => items.forEach((it) => geo.zigZag(it, v.size, v.ridges, v.smooth)) })) });
register('effect.twist', { label: 'Twist…', enabled: hasSel, run: needSel(() => paramDialog({ title: 'Twist', fields: [{ key: 'angle', label: 'Angle', type: 'range', min: -720, max: 720, value: 90 }], apply: (items, v) => items.forEach((it) => geo.twist(it, v.angle)) })) });
register('effect.warp', { label: 'Warp…', enabled: hasSel, run: needSel(() => paramDialog({ title: 'Warp', fields: [{ key: 'style', label: 'Style', type: 'select', value: 'arc', options: [['arc', 'Arc'], ['arch', 'Arch'], ['bulge', 'Bulge'], ['wave', 'Wave'], ['flag', 'Flag'], ['rise', 'Rise'], ['squeeze', 'Squeeze']] }, { key: 'bend', label: 'Bend %', type: 'range', min: -100, max: 100, value: 40 }], apply: (items, v) => items.forEach((it) => { if (it instanceof paper.PointText || it.getItems && it.getItems({ class: paper.PointText }).length) outlineAllText(it); geo.warp(it, v.style, v.bend); }) })) });

// Path ---------------------------------------------------------------------------------
register('path.offset', {
  label: 'Offset path…', enabled: hasSel, run: needSel(() => {
    const items = sel().filter(isPathLike);
    if (!items.length) { editor.emit('toast', 'Select a path'); return; }
    paramDialog({
      title: 'Offset path',
      fields: [{ key: 'offset', label: 'Offset', value: 10, step: 0.5 }, { key: 'join', label: 'Joins', type: 'select', value: 'round', options: [['round', 'Round'], ['miter', 'Miter'], ['bevel', 'Bevel']] }],
      apply: (sel_, v, track) => {
        const made = track(items.map((it) => { const r = geo.offsetPath(it, v.offset, v.join); if (r) r.insertBelow(it); return r; }).filter(Boolean));
        editor.select([...items, ...made]);
      },
      label: 'Offset path'
    });
  })
});
register('path.roundCorners', { label: 'Round corners…', enabled: hasSel, run: needSel(() => paramDialog({ title: 'Round corners', fields: [{ key: 'radius', label: 'Radius', type: 'range', min: 0, max: 300, value: 20 }, { key: 'onlySelected', label: 'Only selected anchor points', type: 'checkbox', value: false }], apply: (items, v) => items.forEach((it) => { const paths = it instanceof paper.Path ? [it] : it.getItems ? it.getItems({ class: paper.Path }) : []; paths.forEach((p) => geo.roundCorners(p, v.radius, v.onlySelected)); }) })) });
register('path.addAnchors', { label: 'Add anchor points', enabled: hasSel, run: () => { sel().forEach((it) => { const paths = it instanceof paper.Path ? [it] : it.getItems ? it.getItems({ class: paper.Path }) : []; paths.forEach(geo.addAnchorPoints); }); commitSel('Add anchor points'); } });

// Object -------------------------------------------------------------------------------
register('object.blend', {
  label: 'Blend…', enabled: has2, run: () => {
    const items = sortByZ(sel());
    if (items.length !== 2) { editor.emit('toast', 'Select exactly two objects to blend'); return; }
    paramDialog({
      title: 'Blend', label: 'Blend',
      fields: [{ key: 'steps', label: 'Specified steps', type: 'range', min: 1, max: 100, value: 6 }],
      apply: (_, v, track) => {
        track(geo.blend(items[0], items[1], Math.round(v.steps))).forEach((s) => s.insertBelow(items[1]));
      },
      finish: () => {
        const g = new paper.Group({ insert: false });
        g.insertAbove(items[1]);
        const parts = [items[0], ...items[0].parent.children.filter((c) => c.data && /^Blend step/.test(c.data.kind || '')), items[1]];
        g.addChildren(parts);
        g.data.kind = 'Blend';
        editor.select(g);
      }
    });
  }
});
function repeatDialog(kind) {
  const items = sortByZ(sel());
  const fields = kind === 'radial'
    ? [{ key: 'count', label: 'Instances', type: 'range', min: 2, max: 72, value: 8 }, { key: 'radius', label: 'Radius', type: 'range', min: 0, max: 1500, value: 120 }]
    : kind === 'grid'
      ? [{ key: 'rows', label: 'Rows', type: 'range', min: 1, max: 30, value: 3 }, { key: 'cols', label: 'Columns', type: 'range', min: 1, max: 30, value: 3 }, { key: 'gx', label: 'Horizontal spacing', value: 20 }, { key: 'gy', label: 'Vertical spacing', value: 20 }]
      : [{ key: 'axis', label: 'Mirror axis', type: 'select', value: 'vertical', options: [['vertical', 'Vertical'], ['horizontal', 'Horizontal']] }, { key: 'gap', label: 'Gap', value: 0 }];
  paramDialog({
    title: `${kind[0].toUpperCase() + kind.slice(1)} repeat`, label: 'Repeat', fields,
    apply: (_, v, track) => {
      const made = track(kind === 'radial' ? geo.radialRepeat(items, Math.round(v.count), v.radius) : kind === 'grid' ? geo.gridRepeat(items, Math.round(v.rows), Math.round(v.cols), v.gx, v.gy) : geo.mirrorRepeat(items, v.axis, v.gap));
      made.forEach((m) => m.insertAbove(items[items.length - 1]));
      editor.select([...items, ...made]);
    }
  });
}
register('object.repeatRadial', { label: 'Repeat radial…', enabled: hasSel, run: needSel(() => repeatDialog('radial')) });
register('object.repeatGrid', { label: 'Repeat grid…', enabled: hasSel, run: needSel(() => repeatDialog('grid')) });
register('object.repeatMirror', { label: 'Repeat mirror…', enabled: hasSel, run: needSel(() => repeatDialog('mirror')) });

register('object.transformEach', {
  label: 'Transform each…', key: 'Mod+Alt+Shift+D', enabled: hasSel, run: needSel(() => {
    const items = [...sel()];
    paramDialog({
      title: 'Transform each', label: 'Transform each',
      fields: [
        { key: 'sx', label: 'Scale horizontal %', value: 100 }, { key: 'sy', label: 'Scale vertical %', value: 100 },
        { key: 'dx', label: 'Move horizontal', value: 0 }, { key: 'dy', label: 'Move vertical', value: 0 },
        { key: 'angle', label: 'Rotate', value: 0 },
        { key: 'rx', label: 'Reflect X', type: 'checkbox', value: false }, { key: 'ry', label: 'Reflect Y', type: 'checkbox', value: false },
        { key: 'random', label: 'Random', type: 'checkbox', value: false },
        { key: 'copies', label: 'Copies (each copy repeats the transformation)', value: 0, min: 0, max: 200 }
      ],
      apply: (_, v, track) => {
        const copies = [];
        let seed = 11;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return v.random ? (seed - 1) / 2147483646 : 1; };
        const tf = (it) => {
          const c = it.bounds.center;
          const r = rnd();
          it.scale(1 + (v.sx / 100 - 1) * r || 0.001, 1 + (v.sy / 100 - 1) * r || 0.001, c);
          it.rotate(v.angle * r, c);
          it.translate(new paper.Point(v.dx * r, v.dy * r));
          if (v.rx) it.scale(-1, 1, c);
          if (v.ry) it.scale(1, -1, c);
        };
        if (!v.copies) items.forEach(tf);
        else {
          items.forEach((it) => {
            let prev = it;
            for (let i = 0; i < Math.min(200, Math.round(v.copies)); i++) { const c = prev.clone(); tf(c); copies.push(c); track(c); prev = c; }
          });
        }
        editor.select([...items, ...copies]);
      }
    });
  })
});

register('object.imageTrace', {
  label: 'Image trace…', enabled: () => sel().some((it) => it instanceof paper.Raster), run: () => {
    const raster = sel().find((it) => it instanceof paper.Raster);
    if (!raster) { editor.emit('toast', 'Select a placed image to trace'); return; }
    const PRESETS = {
      bw: { numberofcolors: 2, colorsampling: 0, pal: [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }], blurradius: 0, pathomit: 8 },
      c3: { numberofcolors: 3, colorquantcycles: 3, pathomit: 8, blurradius: 1 },
      c6: { numberofcolors: 6, colorquantcycles: 3, pathomit: 6 },
      c16: { numberofcolors: 16, colorquantcycles: 3, pathomit: 4 },
      detailed: { numberofcolors: 32, ltres: 0.5, qtres: 0.5, pathomit: 2, colorquantcycles: 3 },
      smooth: { numberofcolors: 8, ltres: 3, qtres: 3, pathomit: 12, blurradius: 3 }
    };
    let result = null;
    const make = (v, track) => {
      const src = raster.getImageData(new paper.Rectangle(0, 0, raster.width, raster.height));
      const maxSide = 600;
      let imgd = src;
      const s = Math.min(1, maxSide / Math.max(raster.width, raster.height));
      if (s < 1) {
        const c = document.createElement('canvas');
        c.width = Math.round(raster.width * s); c.height = Math.round(raster.height * s);
        const tmp = document.createElement('canvas'); tmp.width = raster.width; tmp.height = raster.height;
        tmp.getContext('2d').putImageData(src, 0, 0);
        c.getContext('2d').drawImage(tmp, 0, 0, c.width, c.height);
        imgd = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      }
      const opts = { ...PRESETS[v.preset], viewbox: true, roundcoords: 2, linefilter: true };
      if (v.preset !== 'bw') opts.numberofcolors = Math.round(v.colors);
      opts.pathomit = Math.round(v.noise);
      const svg = ImageTracer.imagedataToSVG(imgd, opts);
      const item = editor.project.importSVG(svg, { insert: false, expandShapes: true });
      if (item.clipped && item.firstChild && item.firstChild.clipMask) { item.firstChild.remove(); item.clipped = false; }
      if (v.ignoreWhite) item.getItems({ match: (i) => i.fillColor && i.fillColor.brightness > 0.96 && i.fillColor.saturation < 0.05 }).forEach((i) => i.remove());
      item.fitBounds(raster.bounds);
      item.data.kind = 'Traced image';
      item.insertAbove(raster);
      result = item;
      track(item);
      editor.view.update();
    };
    editor.select(raster);
    paramDialog({
      title: 'Image trace', label: 'Image trace', preview: true,
      fields: [
        { key: 'preset', label: 'Preset', type: 'select', value: 'c6', options: [['bw', 'Black and white'], ['c3', '3 colors'], ['c6', '6 colors'], ['c16', '16 colors'], ['detailed', 'High fidelity'], ['smooth', 'Smooth shapes']] },
        { key: 'colors', label: 'Colors', type: 'range', min: 2, max: 64, value: 6 },
        { key: 'noise', label: 'Ignore specks smaller than', type: 'range', min: 0, max: 100, value: 8 },
        { key: 'ignoreWhite', label: 'Ignore white', type: 'checkbox', value: true },
        { key: 'keep', label: 'Keep the original image', type: 'checkbox', value: false }
      ],
      apply: (_, v, track) => {
        make(v, track);
        raster.visible = !!v.keep;
        editor.select(result);
      },
      finish: (v) => { if (!v.keep) raster.remove(); }
    });
  }
});

// Type ---------------------------------------------------------------------------------
register('type.outlines', {
  label: 'Create outlines', key: 'Mod+Shift+O', enabled: () => sel().some((it) => it instanceof paper.PointText || (it.getItems && it.getItems({ class: paper.PointText }).length)), run: () => {
    const out = [];
    sel().forEach((it) => {
      if (it instanceof paper.PointText) {
        const holder = new paper.Group({ insert: false });
        holder.insertAbove(it); holder.addChild(it);
        outlineAllText(holder);
        const cp = holder.firstChild; cp.insertAbove(holder); holder.remove(); out.push(cp);
      } else { outlineAllText(it); out.push(it); }
    });
    editor.select(out);
    commitSel('Create outlines');
  }
});
register('type.onPath', {
  label: 'Text on path', enabled: () => sel().some((it) => it instanceof paper.PointText) && sel().some((it) => it instanceof paper.Path), run: () => {
    const text = sel().find((it) => it instanceof paper.PointText);
    const path = sel().find((it) => it instanceof paper.Path);
    if (!text || !path) { editor.emit('toast', 'Select one text object and one path'); return; }
    editor.select([text, path]);
    paramDialog({
      title: 'Text on path', label: 'Text on path',
      fields: [
        { key: 'align', label: 'Align', type: 'select', value: 'center', options: [['start', 'Start'], ['center', 'Center'], ['end', 'End']] },
        { key: 'offset', label: 'Offset', type: 'range', min: -1000, max: 1000, value: 0 },
        { key: 'flip', label: 'Flip to the other side', type: 'checkbox', value: false },
        { key: 'keepText', label: 'Keep the original text', type: 'checkbox', value: false }
      ],
      apply: (_, v, track) => {
        const made = track(textAlongPath(text, path, v));
        made.insertAbove(path);
        text.visible = !!v.keepText;
        editor.select([made, path]);
      },
      finish: (v) => { if (!v.keepText) text.remove(); }
    });
  }
});

// Artboards ----------------------------------------------------------------------------
function placeNewArtboard(width, height) {
  const boards = editor.doc.artboards;
  const right = Math.max(...boards.map((b) => b.x + b.width));
  const top = Math.min(...boards.map((b) => b.y));
  return { x: right + 80, y: top, width, height };
}
register('artboard.new', {
  label: 'New artboard', run: () => {
    const ab = editor.doc.artboard;
    editor.doc.artboards.push({ name: `Artboard ${editor.doc.artboards.length + 1}`, ...placeNewArtboard(ab.width, ab.height), background: '#ffffff', transparent: false });
    editor.doc.activeArtboard = editor.doc.artboards.length - 1;
    history.commit('New artboard');
    editor.emit('artboards'); editor.emit('doc'); renderUnder();
    editor.fitAllArtboards();
  }
});
register('artboard.duplicate', {
  label: 'Duplicate artboard', run: () => {
    const ab = editor.doc.artboard;
    const rect = editor.artboardRect();
    const pos = placeNewArtboard(ab.width, ab.height);
    const delta = new paper.Point(pos.x - ab.x, pos.y - ab.y);
    editor.allTopLevelItems().filter((it) => rect.contains(it.bounds.center)).forEach((it) => { const c = it.clone(); c.translate(delta); });
    editor.doc.artboards.push({ ...ab, name: `${ab.name} copy`, ...pos });
    editor.doc.activeArtboard = editor.doc.artboards.length - 1;
    history.commit('Duplicate artboard');
    editor.emit('artboards'); editor.emit('doc'); renderUnder();
    editor.fitAllArtboards();
  }
});
register('artboard.delete', { label: 'Delete artboard', enabled: () => editor.doc.artboards.length > 1, run: () => deleteArtboard(editor.doc.activeArtboard) });
register('artboard.options', { label: 'Artboard options…', run: () => artboardOptions() });
register('artboard.fitAll', { label: 'Fit all artboards', key: 'Mod+Alt+9', run: () => editor.fitAllArtboards() });
register('artboard.next', { label: 'Next artboard', key: 'Alt+]', run: () => { editor.setActiveArtboard((editor.doc.activeArtboard + 1) % editor.doc.artboards.length); editor.fitArtboard(); renderUnder(); } });
register('artboard.prev', { label: 'Previous artboard', key: 'Alt+[', run: () => { const n = editor.doc.artboards.length; editor.setActiveArtboard((editor.doc.activeArtboard - 1 + n) % n); editor.fitArtboard(); renderUnder(); } });
register('artboard.fitToArtwork', {
  label: 'Fit artboard to artwork', run: () => {
    const items = editor.allTopLevelItems().filter((it) => it.visible);
    if (!items.length) return;
    const b = items.reduce((r, it) => (r ? r.unite(it.bounds) : it.bounds.clone()), null);
    Object.assign(editor.doc.artboard, { x: Math.floor(b.x), y: Math.floor(b.y), width: Math.ceil(b.width), height: Math.ceil(b.height) });
    history.commit('Fit artboard to artwork');
    editor.emit('artboards'); editor.emit('doc'); renderUnder(); editor.fitArtboard();
  }
});

// Guides -------------------------------------------------------------------------------
register('view.showGuides', { label: 'Show guides', key: 'Mod+;', checked: () => editor.settings.showGuides, run: () => { editor.settings.showGuides = !editor.settings.showGuides; editor.emit('settings'); drawOverlay(); } });
register('view.lockGuides', { label: 'Lock guides', key: 'Mod+Alt+;', checked: () => editor.settings.lockGuides, run: () => { editor.settings.lockGuides = !editor.settings.lockGuides; editor.emit('settings'); } });
register('view.clearGuides', { label: 'Clear guides', run: () => { editor.doc.guides = []; history.commit('Clear guides'); drawOverlay(); } });
register('view.centerGuides', { label: 'Add guides at artboard center', run: () => { const r = editor.artboardRect(); editor.doc.guides.push({ axis: 'x', pos: r.center.x }, { axis: 'y', pos: r.center.y }); editor.settings.showGuides = true; history.commit('Center guides'); drawOverlay(); } });

export { reflect, addGuide };
