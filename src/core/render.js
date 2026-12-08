// Rendering of everything that is not artwork: pasteboard, artboard, grid,
// rulers, selection frame, handles, hover highlight and smart guides.
import { editor, paper, ACCENT, GUIDE } from './editor.js';

let under, ctx, rulerH, rulerV, rh, rv;
export const overlayState = { hover: null, marquee: null, guides: [], preview: null, extra: null };

export function initRender(underCanvas, rulerHCanvas, rulerVCanvas) {
  under = underCanvas; ctx = under.getContext('2d');
  rulerH = rulerHCanvas; rh = rulerH.getContext('2d');
  rulerV = rulerVCanvas; rv = rulerV.getContext('2d');
  editor.on('view', () => { renderUnder(); drawOverlay(); });
  editor.on('selection', drawOverlay);
  editor.on('change', drawOverlay);
  editor.on('doc', renderUnder);
}

function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function sizeCanvas(c, w, h) {
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  }
  return dpr;
}

export function renderUnder() {
  if (!under || !editor.view) return;
  const vs = editor.view.viewSize;
  const dpr = sizeCanvas(under, vs.width, vs.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = cssVar('--pasteboard', '#15172a');
  ctx.fillRect(0, 0, vs.width, vs.height);
  const boards = editor.doc.artboards;
  boards.forEach((ab, index) => drawArtboard(ab, index === editor.doc.activeArtboard, boards.length > 1));
  renderRulers();
}

function drawArtboard(ab, active, labelled) {
  const { width, height, background, transparent } = ab;
  const a = editor.view.projectToView(new paper.Point(ab.x || 0, ab.y || 0));
  const b = editor.view.projectToView(new paper.Point((ab.x || 0) + width, (ab.y || 0) + height));
  const w = b.x - a.x, h = b.y - a.y;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(a.x, a.y, w, h);
  ctx.restore();
  if (transparent) {
    const s = 10;
    ctx.save();
    ctx.beginPath(); ctx.rect(a.x, a.y, w, h); ctx.clip();
    ctx.fillStyle = '#e6e6ee';
    for (let y = Math.floor(a.y); y < a.y + h; y += s) {
      for (let x = Math.floor(a.x) + ((Math.floor((y - a.y) / s) % 2) * s); x < a.x + w; x += s * 2) ctx.fillRect(x, y, s, s);
    }
    ctx.restore();
  } else {
    ctx.fillStyle = background || '#ffffff';
    ctx.fillRect(a.x, a.y, w, h);
  }
  if (editor.settings.showGrid) {
    let step = editor.settings.gridSize * editor.zoom;
    let mult = 1;
    while (step * mult < 8) mult *= 2;
    step *= mult;
    ctx.save();
    ctx.beginPath(); ctx.rect(a.x, a.y, w, h); ctx.clip();
    ctx.strokeStyle = 'rgba(61,139,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = a.x; x <= b.x; x += step) { ctx.moveTo(Math.round(x) + 0.5, a.y); ctx.lineTo(Math.round(x) + 0.5, b.y); }
    for (let y = a.y; y <= b.y; y += step) { ctx.moveTo(a.x, Math.round(y) + 0.5); ctx.lineTo(b.x, Math.round(y) + 0.5); }
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = active && labelled ? ACCENT : 'rgba(0,0,0,0.25)';
  ctx.lineWidth = active && labelled ? 1.5 : 1;
  ctx.strokeRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(w), Math.round(h));
  if (labelled) {
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.fillStyle = active ? ACCENT : cssVar('--muted', '#8f94ad');
    ctx.fillText(ab.name || 'Artboard', a.x, a.y - 6);
  }
}

function niceStep(zoom) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000];
  return steps.find((s) => s * zoom >= 60) || 10000;
}

export function renderRulers(cursor) {
  if (!rulerH || !editor.view) return;
  const show = editor.settings.rulers;
  document.body.classList.toggle('no-rulers', !show);
  if (!show) return;
  const zoom = editor.zoom;
  const step = niceStep(zoom);
  const bgc = cssVar('--panel', '#1b1e30');
  const fg = cssVar('--muted', '#8b90a8');
  const rH = rulerH.getBoundingClientRect();
  const W = rH.width, H = rH.height;
  let dpr = sizeCanvas(rulerH, W, H);
  rh.setTransform(dpr, 0, 0, dpr, 0, 0);
  rh.fillStyle = bgc; rh.fillRect(0, 0, W, H);
  rh.strokeStyle = fg; rh.fillStyle = fg; rh.font = '10px Inter, system-ui, sans-serif';
  rh.beginPath();
  const left = editor.view.viewToProject(new paper.Point(0, 0)).x;
  const right = editor.view.viewToProject(new paper.Point(W, 0)).x;
  for (let x = Math.floor(left / step) * step; x <= right; x += step) {
    const vx = Math.round(editor.view.projectToView(new paper.Point(x, 0)).x) + 0.5;
    rh.moveTo(vx, H); rh.lineTo(vx, H * 0.35);
    rh.fillText(String(x), vx + 3, 10);
    for (let i = 1; i < 5; i++) {
      const sx = Math.round(editor.view.projectToView(new paper.Point(x + (step * i) / 5, 0)).x) + 0.5;
      rh.moveTo(sx, H); rh.lineTo(sx, H * 0.72);
    }
  }
  rh.stroke();
  const rV = rulerV.getBoundingClientRect();
  const VW = rV.width, VH = rV.height;
  dpr = sizeCanvas(rulerV, VW, VH);
  rv.setTransform(dpr, 0, 0, dpr, 0, 0);
  rv.fillStyle = bgc; rv.fillRect(0, 0, VW, VH);
  rv.strokeStyle = fg; rv.fillStyle = fg; rv.font = '10px Inter, system-ui, sans-serif';
  rv.beginPath();
  const top = editor.view.viewToProject(new paper.Point(0, 0)).y;
  const bottom = editor.view.viewToProject(new paper.Point(0, VH)).y;
  for (let y = Math.floor(top / step) * step; y <= bottom; y += step) {
    const vy = Math.round(editor.view.projectToView(new paper.Point(0, y)).y) + 0.5;
    rv.moveTo(VW, vy); rv.lineTo(VW * 0.35, vy);
    rv.save(); rv.translate(9, vy + 3); rv.rotate(-Math.PI / 2); rv.fillText(String(y), 0, 0); rv.restore();
    for (let i = 1; i < 5; i++) {
      const sy = Math.round(editor.view.projectToView(new paper.Point(0, y + (step * i) / 5)).y) + 0.5;
      rv.moveTo(VW, sy); rv.lineTo(VW * 0.72, sy);
    }
  }
  rv.stroke();
  if (cursor) {
    const c = editor.view.projectToView(cursor);
    rh.fillStyle = ACCENT; rh.fillRect(Math.round(c.x), 0, 1, H);
    rv.fillStyle = ACCENT; rv.fillRect(0, Math.round(c.y), VW, 1);
  }
}

// Overlay ----------------------------------------------------------------------
export const HANDLE_NAMES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
editor.handles = [];

function ov(item) { editor.overlay.addChild(item); return item; }

export function drawOverlay() {
  if (!editor.overlay) return;
  editor.overlay.removeChildren();
  editor.handles = [];
  const z = editor.zoom;
  const px = (n) => n / z;
  const { Path, Point, Rectangle } = paper;
  editor.pruneSelection();

  if (overlayState.hover && !editor.selection.includes(overlayState.hover) && overlayState.hover.isInserted()) {
    outline(overlayState.hover, ACCENT, px(1.5));
  }

  const showFrame = editor.toolName === 'select' && editor.selection.length;
  if (showFrame) {
    if (editor.selection.length <= 40) editor.selection.forEach((it) => outline(it, ACCENT, px(1)));
    const b = editor.selectionBounds();
    if (b) {
      ov(new Path.Rectangle({ rectangle: b, strokeColor: ACCENT, strokeWidth: px(1), insert: false }));
      const pts = {
        nw: b.topLeft, n: b.topCenter, ne: b.topRight, e: b.rightCenter,
        se: b.bottomRight, s: b.bottomCenter, sw: b.bottomLeft, w: b.leftCenter
      };
      const hs = px(8);
      HANDLE_NAMES.forEach((name) => {
        if ((b.width * z < 24 || b.height * z < 24) && name.length === 1) return;
        const r = new Path.Rectangle({ rectangle: new Rectangle(pts[name].subtract(hs / 2), new paper.Size(hs, hs)), fillColor: '#ffffff', strokeColor: ACCENT, strokeWidth: px(1.5), insert: false });
        ov(r);
        editor.handles.push({ name, point: pts[name] });
      });
      const rp = b.topCenter.subtract(new Point(0, px(26)));
      ov(new Path.Line({ from: b.topCenter, to: rp, strokeColor: ACCENT, strokeWidth: px(1), insert: false }));
      ov(new Path.Circle({ center: rp, radius: px(5.5), fillColor: ACCENT, strokeColor: '#ffffff', strokeWidth: px(1.5), insert: false }));
      editor.handles.push({ name: 'rotate', point: rp });
    }
  }

  if (editor.settings.showGuides) {
    const vb = editor.view.bounds;
    editor.doc.guides.forEach((g) => {
      const line = g.axis === 'x'
        ? new Path.Line({ from: [g.pos, vb.top - 10], to: [g.pos, vb.bottom + 10], insert: false })
        : new Path.Line({ from: [vb.left - 10, g.pos], to: [vb.right + 10, g.pos], insert: false });
      line.strokeColor = g === overlayState.activeGuide ? GUIDE : '#22d3ee';
      line.strokeWidth = px(1);
      ov(line);
    });
  }
  if (overlayState.artboardFrame) overlayState.artboardFrame(ov, px);

  if (overlayState.marquee) {
    ov(new Path.Rectangle({ rectangle: overlayState.marquee, strokeColor: ACCENT, strokeWidth: px(1), dashArray: [px(4), px(3)], fillColor: new paper.Color(1, 0.65, 0.16, 0.08), insert: false }));
  }
  overlayState.guides.forEach((g) => {
    ov(new Path.Line({ from: g.from, to: g.to, strokeColor: GUIDE, strokeWidth: px(1), insert: false }));
  });
  if (overlayState.preview) {
    const p = overlayState.preview.clone({ insert: false });
    ov(p);
  }
  if (overlayState.extra) overlayState.extra(ov, px);
}

function outline(item, color, width) {
  const { Path, CompoundPath, PointText, Raster, Group } = paper;
  if (item instanceof Path || item instanceof CompoundPath) {
    const c = item.clone({ insert: false, deep: true });
    c.fillColor = null; c.strokeColor = color; c.strokeWidth = width; c.dashArray = null; c.opacity = 1; c.blendMode = 'normal'; c.shadowColor = null;
    if (c instanceof CompoundPath) c.children.forEach((ch) => { ch.fillColor = null; });
    ov(c);
  } else if (item instanceof Group && item.children.length < 60 && !item.clipped) {
    item.children.forEach((ch) => outline(ch, color, width));
  } else if (item instanceof PointText || item instanceof Raster || item instanceof Group) {
    ov(new Path.Rectangle({ rectangle: item.bounds, strokeColor: color, strokeWidth: width, insert: false }));
  }
}
