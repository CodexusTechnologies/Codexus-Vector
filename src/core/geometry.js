// Geometry engine extensions: planar division, offset path, round corners,
// distortions and warps, blends, repeats and anchor point utilities.
import { paper } from './editor.js';
import { PaperOffset } from 'paperjs-offset';

const isPathLike = (it) => it instanceof paper.Path || it instanceof paper.CompoundPath;
const area = (it) => Math.abs(it.area || 0);

// Split overlapping shapes into every visible region (used by Divide and Shape Builder).
export function planarDivide(items) {
  let pieces = [];
  let covered = null;
  items.forEach((shape) => {
    const s = shape.clone({ insert: false });
    if (s instanceof paper.Path) s.closed = true;
    const next = [];
    pieces.forEach((p) => {
      const inside = p.intersect(s, { insert: false });
      const outside = p.subtract(s, { insert: false });
      [inside, outside].forEach((r) => { if (r && !r.isEmpty() && area(r) > 0.01) { r.style = p.style; next.push(r); } });
    });
    const fresh = covered ? s.subtract(covered, { insert: false }) : s;
    if (fresh && !fresh.isEmpty() && area(fresh) > 0.01) { fresh.style = shape.style; next.push(fresh); }
    covered = covered ? covered.unite(s, { insert: false }) : s.clone({ insert: false });
    pieces = next;
  });
  // Split compound results into separate islands so each region is individually selectable.
  const out = [];
  pieces.forEach((p) => {
    if (p instanceof paper.CompoundPath) {
      const outer = p.children.filter((c) => c.clockwise === p.children[0].clockwise);
      if (outer.length > 1) {
        outer.forEach((o) => {
          const holes = p.children.filter((c) => c.clockwise !== o.clockwise && o.contains(c.interiorPoint));
          const island = holes.length ? new paper.CompoundPath({ children: [o.clone({ insert: false }), ...holes.map((h) => h.clone({ insert: false }))], insert: false }) : o.clone({ insert: false });
          island.style = p.style;
          out.push(island);
        });
        return;
      }
    }
    out.push(p);
  });
  return out;
}

export function offsetPath(item, distance, join = 'round', limit = 4) {
  const res = PaperOffset.offset(item, distance, { join, limit, insert: false });
  if (res) { res.style = item.style; res.data = { ...item.data, kind: `Offset ${distance}` }; }
  return res;
}

export function outlineStroke(item) {
  const res = PaperOffset.offsetStroke(item, item.strokeWidth / 2, { join: item.strokeJoin || 'miter', cap: item.strokeCap || 'butt', limit: item.miterLimit || 4, insert: false });
  if (res) {
    res.fillColor = item.strokeColor;
    res.strokeColor = null;
    res.strokeWidth = 0;
    res.opacity = item.opacity;
    res.data = { ...item.data, kind: 'Outlined stroke' };
  }
  return res;
}

// Replace sharp corners with circular arcs of the given radius.
export function roundCorners(path, radius, onlySelected = false) {
  const segs = path.segments;
  const n = segs.length;
  if (n < 3) return;
  const pts = segs.map((s) => ({ p: s.point.clone(), hin: s.handleIn.clone(), hout: s.handleOut.clone(), sel: s.selected }));
  const out = [];
  pts.forEach((s, i) => {
    const isEnd = !path.closed && (i === 0 || i === n - 1);
    const corner = s.hin.isZero() && s.hout.isZero();
    if (isEnd || !corner || (onlySelected && !s.sel)) { out.push(new paper.Segment(s.p, s.hin, s.hout)); return; }
    const prev = pts[(i - 1 + n) % n].p, next = pts[(i + 1) % n].p;
    const a = prev.subtract(s.p), b = next.subtract(s.p);
    const angle = Math.acos(Math.max(-1, Math.min(1, a.normalize().dot(b.normalize()))));
    if (angle < 0.01 || angle > Math.PI - 0.01) { out.push(new paper.Segment(s.p)); return; }
    let t = radius / Math.tan(angle / 2);
    t = Math.min(t, a.length / 2, b.length / 2);
    const r = t * Math.tan(angle / 2);
    const theta = Math.PI - angle;
    const h = (4 / 3) * Math.tan(theta / 4) * r;
    const p1 = s.p.add(a.normalize(t)), p2 = s.p.add(b.normalize(t));
    out.push(new paper.Segment(p1, null, a.normalize(-h)));
    out.push(new paper.Segment(p2, b.normalize(-h), null));
  });
  path.removeSegments();
  path.addSegments(out);
}

export function addAnchorPoints(path) {
  for (let i = path.curves.length - 1; i >= 0; i--) path.curves[i].divideAtTime(0.5);
}

// Subdivide so point based distortions keep curves smooth.
function densify(path, pieces = 4) {
  for (let i = path.curves.length - 1; i >= 0; i--) {
    const c = path.curves[i];
    for (let k = pieces - 1; k >= 1; k--) c.divideAtTime(k / pieces);
  }
}

function eachPath(item, fn) {
  if (item instanceof paper.Path) fn(item);
  else if (item.children) item.children.forEach((c) => eachPath(c, fn));
}

function mapPoints(item, f) {
  eachPath(item, (p) => p.segments.forEach((s) => {
    const pt = s.point.clone();
    const hi = pt.add(s.handleIn), ho = pt.add(s.handleOut);
    s.point = f(pt);
    s.handleIn = f(hi).subtract(s.point);
    s.handleOut = f(ho).subtract(s.point);
  }));
}

export function puckerBloat(item, amount) {
  const c = item.bounds.center;
  eachPath(item, (p) => {
    const anchors = p.segments.length;
    addAnchorPoints(p);
    p.segments.forEach((s, i) => {
      const isMid = i % 2 === 1;
      const v = s.point.subtract(c);
      const k = amount / 100;
      s.point = c.add(v.multiply(isMid ? 1 - k : 1 + k * 0.25));
      s.handleIn = s.handleIn.multiply(isMid ? 1 + k : 1 - Math.min(0.9, Math.abs(k)));
      s.handleOut = s.handleOut.multiply(isMid ? 1 + k : 1 - Math.min(0.9, Math.abs(k)));
    });
    if (anchors && amount > 0) p.segments.forEach((s, i) => { if (i % 2 === 1) s.smooth(); });
  });
}

function seeded(seed) {
  let s = seed % 2147483647 || 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

export function roughen(item, size, detail, smooth = false, seed = 1) {
  const rnd = seeded(seed);
  eachPath(item, (p) => {
    p.flatten(Math.max(0.5, 100 / Math.max(1, detail)));
    p.segments.forEach((s) => { s.point = s.point.add(new paper.Point((rnd() - 0.5) * 2 * size, (rnd() - 0.5) * 2 * size)); });
    if (smooth) p.smooth({ type: 'catmull-rom' });
  });
}

export function zigZag(item, size, ridges, smooth = false) {
  eachPath(item, (p) => {
    const len = p.length;
    const steps = Math.max(2, Math.round(ridges * 2 * (p.curves.length || 1)));
    const pts = [];
    const count = p.closed ? steps : steps + 1;
    for (let i = 0; i < count; i++) {
      const off = (len * i) / steps;
      const pt = p.getPointAt(Math.min(off, len));
      const nrm = p.getNormalAt(Math.min(off, len)) || new paper.Point(0, 1);
      pts.push(pt.add(nrm.multiply(i % 2 ? size : -size)));
    }
    p.removeSegments();
    p.addSegments(pts);
    if (smooth) p.smooth({ type: 'catmull-rom' });
  });
}

export function twist(item, angle) {
  const c = item.bounds.center;
  const maxD = Math.max(1, item.bounds.width, item.bounds.height) / 2;
  eachPath(item, (p) => densify(p, 3));
  mapPoints(item, (pt) => {
    const v = pt.subtract(c);
    return c.add(v.rotate((angle * Math.min(1, v.length / maxD)), new paper.Point(0, 0)));
  });
}

export function warp(item, style, bend) {
  const b = item.bounds.clone();
  eachPath(item, (p) => densify(p, 4));
  const k = bend / 100;
  mapPoints(item, (pt) => {
    const u = (pt.x - b.left) / (b.width || 1) * 2 - 1; // -1..1
    const v = (pt.y - b.top) / (b.height || 1);          // 0..1
    switch (style) {
      case 'arc': return new paper.Point(pt.x, pt.y - k * b.height * 0.5 * (1 - u * u));
      case 'arch': return new paper.Point(pt.x, pt.y - k * b.height * 0.5 * (1 - u * u) * (1 - v));
      case 'bulge': return new paper.Point(pt.x, pt.y + k * b.height * 0.5 * (1 - u * u) * (2 * v - 1));
      case 'wave': return new paper.Point(pt.x, pt.y + k * b.height * 0.25 * Math.sin((u + 1) * Math.PI * 2));
      case 'flag': return new paper.Point(pt.x, pt.y + k * b.height * 0.25 * Math.sin((u + 1) * Math.PI));
      case 'rise': return new paper.Point(pt.x, pt.y - k * b.height * 0.5 * (u + 1) / 2);
      case 'squeeze': return new paper.Point(b.center.x + (pt.x - b.center.x) * (1 - k * 0.5 * (1 - Math.abs(2 * v - 1))), pt.y);
      default: return pt;
    }
  });
}

// Bring two paths to the same number of segments by dividing the longest curves.
function equalize(a, b) {
  const grow = (p, n) => {
    while (p.segments.length < n) {
      let longest = p.curves[0];
      p.curves.forEach((c) => { if (c.length > longest.length) longest = c; });
      longest.divideAtTime(0.5);
    }
  };
  grow(a, b.segments.length);
  grow(b, a.segments.length);
}

function lerpColor(c1, c2, t) {
  if (!c1 && !c2) return null;
  if (!c1 || !c2 || c1.type === 'gradient' || c2.type === 'gradient') return (t < 0.5 ? c1 : c2) && (t < 0.5 ? c1 : c2).clone();
  const a = c1.convert('rgb'), b = c2.convert('rgb');
  return new paper.Color(a.red + (b.red - a.red) * t, a.green + (b.green - a.green) * t, a.blue + (b.blue - a.blue) * t, a.alpha + (b.alpha - a.alpha) * t);
}

// Create intermediate shapes between two objects.
export function blend(a, b, steps) {
  const out = [];
  const single = (x) => (x instanceof paper.Path ? x : null);
  const pa = single(a) && a.clone({ insert: false }), pb = single(b) && b.clone({ insert: false });
  const morph = pa && pb && pa.closed === pb.closed;
  if (morph) {
    equalize(pa, pb);
    // Align start points to reduce twisting on closed shapes.
    if (pa.closed) {
      let best = 0, bestD = Infinity;
      for (let o = 0; o < pb.segments.length; o++) {
        let d = 0;
        pa.segments.forEach((s, i) => { d += s.point.getDistance(pb.segments[(i + o) % pb.segments.length].point); });
        if (d < bestD) { bestD = d; best = o; }
      }
      const segs = pb.segments.map((s) => s.clone());
      pb.removeSegments();
      pb.addSegments(segs.slice(best).concat(segs.slice(0, best)));
      if (pa.clockwise !== pb.clockwise) { /* direction mismatch is acceptable */ }
    }
  }
  for (let i = 1; i <= steps; i++) {
    const t = i / (steps + 1);
    let item;
    if (morph) {
      item = new paper.Path({ closed: pa.closed, insert: false });
      pa.segments.forEach((s, k) => {
        const s2 = pb.segments[k];
        item.add(new paper.Segment(
          s.point.add(s2.point.subtract(s.point).multiply(t)),
          s.handleIn.add(s2.handleIn.subtract(s.handleIn).multiply(t)),
          s.handleOut.add(s2.handleOut.subtract(s.handleOut).multiply(t))
        ));
      });
    } else {
      item = a.clone({ insert: false });
      const sx = (b.bounds.width || 1) / (a.bounds.width || 1), sy = (b.bounds.height || 1) / (a.bounds.height || 1);
      item.scale(1 + (sx - 1) * t, 1 + (sy - 1) * t);
      item.position = a.bounds.center.add(b.bounds.center.subtract(a.bounds.center).multiply(t));
    }
    item.fillColor = lerpColor(a.fillColor, b.fillColor, t);
    item.strokeColor = lerpColor(a.strokeColor, b.strokeColor, t);
    item.strokeWidth = (a.strokeWidth || 0) + ((b.strokeWidth || 0) - (a.strokeWidth || 0)) * t;
    item.opacity = a.opacity + (b.opacity - a.opacity) * t;
    item.data = { kind: `Blend step ${i}` };
    out.push(item);
  }
  return out;
}

export function radialRepeat(items, count, radius) {
  const b = items.reduce((r, it) => (r ? r.unite(it.bounds) : it.bounds.clone()), null);
  const center = b.center.add(new paper.Point(0, radius + b.height / 2));
  const out = [];
  for (let i = 1; i < count; i++) {
    items.forEach((it) => {
      const c = it.clone({ insert: false });
      c.rotate((360 / count) * i, center);
      out.push(c);
    });
  }
  return out;
}

export function gridRepeat(items, rows, cols, gapX, gapY) {
  const b = items.reduce((r, it) => (r ? r.unite(it.bounds) : it.bounds.clone()), null);
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!r && !c) continue;
      items.forEach((it) => {
        const k = it.clone({ insert: false });
        k.translate(new paper.Point(c * (b.width + gapX), r * (b.height + gapY)));
        out.push(k);
      });
    }
  }
  return out;
}

export function mirrorRepeat(items, axis = 'vertical', gap = 0) {
  const b = items.reduce((r, it) => (r ? r.unite(it.bounds) : it.bounds.clone()), null);
  return items.map((it) => {
    const c = it.clone({ insert: false });
    if (axis === 'vertical') c.scale(-1, 1, new paper.Point(b.right + gap / 2, b.center.y));
    else c.scale(1, -1, new paper.Point(b.center.x, b.bottom + gap / 2));
    return c;
  });
}

export { isPathLike };
