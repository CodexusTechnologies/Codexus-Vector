// Built in sample artwork so new users can explore every feature right away.
import { editor, paper, makeGradient } from './editor.js';
import { newDocument, history } from './document.js';
import { textAlongPath } from './fonts.js';
import { radialRepeat } from './geometry.js';
import { setEffect } from './effects.js';

function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

export function loadSample() {
  newDocument({ name: 'Sunset Poster', width: 1200, height: 800, background: '#0f1124' });
  const { Path, Point, Group, PointText, Color } = paper;
  const W = 1200, H = 800;
  const rnd = seeded(7);

  const sky = editor.userLayers()[0];
  sky.name = 'Sky';
  const bg = new Path.Rectangle({ point: [0, 0], size: [W, H] });
  bg.fillColor = new Color({ gradient: { stops: [['#15173a', 0], ['#3b1d5e', 0.55], ['#ff7a59', 1]] }, origin: [0, 0], destination: [0, H] });
  bg.data.kind = 'Sky gradient';

  const stars = new Group();
  stars.data.kind = 'Stars';
  for (let i = 0; i < 70; i++) {
    const s = new Path.Circle({ center: [rnd() * W, rnd() * H * 0.5], radius: 0.6 + rnd() * 1.8, fillColor: '#ffffff' });
    s.opacity = 0.35 + rnd() * 0.6;
    stars.addChild(s);
  }

  const sun = new Path.Circle({ center: [860, 520], radius: 135 });
  sun.fillColor = new Color({ gradient: { stops: [['#ffe29a', 0], ['#ffa72a', 0.55], ['#ff5f6d', 1]], radial: true }, origin: [860, 440], destination: [860, 655] });
  sun.data.kind = 'Sun';

  const land = editor.newLayer('Landscape');
  const ridge = (y, amp, seed, colors, name) => {
    const r = seeded(seed);
    const p = new Path();
    p.add(new Point(0, H));
    for (let x = 0; x <= W; x += 100) p.add(new Point(x, y - r() * amp));
    p.add(new Point(W, H));
    p.closed = true;
    p.smooth({ type: 'catmull-rom', from: 1, to: p.segments.length - 2 });
    p.fillColor = new Color({ gradient: { stops: colors }, origin: [0, y - amp], destination: [0, H] });
    p.data.kind = name;
    return p;
  };
  const far = ridge(575, 80, 3, ['#5b2a6e', '#2a1745'], 'Far mountains');
  far.opacity = 0.92;
  ridge(640, 90, 11, ['#3a1d55', '#1a1030'], 'Mid mountains');
  const front = ridge(715, 60, 23, ['#1f2236', '#0f1124'], 'Front hills');
  front.strokeColor = null;

  const brand = editor.newLayer('Brand');
  const curve = new Path({ strokeColor: '#ffa72a', strokeWidth: 8, strokeCap: 'round' });
  curve.add(new paper.Segment(new Point(140, 330), null, new Point(120, -10)));
  curve.add(new paper.Segment(new Point(380, 210), new Point(-110, 40), new Point(110, -40)));
  curve.add(new paper.Segment(new Point(600, 120), new Point(-80, 40), null));
  curve.data.kind = 'Signature curve';

  const anchors = new Group();
  anchors.data.kind = 'Anchor points';
  [[140, 330], [600, 120]].forEach(([x, y]) => {
    anchors.addChild(new Path.Rectangle({ center: [x, y], size: [26, 26], radius: 5, fillColor: '#ffffff', strokeColor: '#ffa72a', strokeWidth: 5 }));
  });
  const handle = new Path.Line({ from: [270, 250], to: [490, 170], strokeColor: '#ffffff', strokeWidth: 2, dashArray: [6, 6] });
  handle.opacity = 0.7;
  anchors.addChild(handle);
  [[270, 250], [490, 170]].forEach(([x, y]) => anchors.addChild(new Path.Circle({ center: [x, y], radius: 8, fillColor: '#ffffff' })));

  const nib = new Path();
  nib.addSegments([[380, 150], [410, 205], [395, 240], [365, 240], [350, 205]]);
  nib.closed = true;
  nib.fillColor = makeGradient(nib.bounds, { from: '#ffc15e', to: '#ff7a1a', angle: 90 }, false);
  nib.data.kind = 'Pen nib';
  const slit = new Path.Line({ from: [380, 168], to: [380, 214], strokeColor: '#1f2236', strokeWidth: 4, strokeCap: 'round' });
  slit.data.kind = 'Nib slit';
  const eye = new Path.Circle({ center: [380, 214], radius: 7, fillColor: '#1f2236' });
  eye.data.kind = 'Nib eye';
  const pen = new Group([nib, slit, eye]);
  pen.data.kind = 'Pen';
  pen.position = new Point(380, 210);

  const title = new PointText({ point: [140, 560], content: 'Codexus Vector', fillColor: '#ffffff', fontFamily: 'Inter, system-ui, sans-serif', fontWeight: '800', fontSize: 84 });
  title.data.kind = 'Title';
  const sub = new PointText({ point: [144, 612], content: 'Design without limits. Every curve, every pixel, every device.', fillColor: '#ffd9a8', fontFamily: 'Inter, system-ui, sans-serif', fontWeight: '500', fontSize: 26 });
  sub.data.kind = 'Subtitle';

  const badge = new Path.RegularPolygon({ center: [1060, 140], sides: 6, radius: 64 });
  badge.fillColor = new Color({ gradient: { stops: ['#3d8bff', '#020181'] }, origin: [1000, 80], destination: [1120, 200] });
  badge.strokeColor = '#ffffff';
  badge.strokeWidth = 4;
  badge.data.kind = 'Badge';
  const star = new Path.Star({ center: [1060, 140], points: 5, radius1: 34, radius2: 15, fillColor: '#ffa72a' });
  star.data.kind = 'Star';

  setEffect(title, 'shadow', { enabled: true, color: '#0b0d1f', opacity: 0.55, x: 0, y: 8, blur: 18 });
  setEffect(sun, 'glow', { enabled: true, color: '#ff9a3c', opacity: 0.7, x: 0, y: 0, blur: 60 });

  // Second artboard: a round emblem built with repeat, text on path and effects.
  editor.doc.artboards[0].name = 'Poster';
  editor.doc.artboards.push({ name: 'Emblem', x: 1320, y: 0, width: 800, height: 800, background: '#14162a', transparent: false });
  const emblem = editor.newLayer('Emblem');
  const cx = 1720, cy = 400;
  const disc = new Path.Circle({ center: [cx, cy], radius: 250 });
  disc.fillColor = new Color({ gradient: { stops: [['#2b2f55', 0], ['#14162a', 1]], radial: true }, origin: [cx, cy - 60], destination: [cx, cy + 260] });
  disc.strokeColor = '#ffa72a';
  disc.strokeWidth = 6;
  disc.data.kind = 'Emblem disc';
  const petal = new Path.Ellipse({ center: [cx, cy - 120], size: [56, 150] });
  petal.fillColor = new Color({ gradient: { stops: ['#ffc15e', '#ff7a1a'] }, origin: [cx, cy - 195], destination: [cx, cy - 45] });
  petal.opacity = 0.9;
  petal.data.kind = 'Petal';
  const petals = new Group([petal, ...radialRepeat([petal], 12, 0).map((p) => { p.data.kind = 'Petal'; return p; })]);
  petals.data.kind = 'Petal ring';
  petals.position = new Point(cx, cy);
  const core = new Path.Circle({ center: [cx, cy], radius: 58, fillColor: '#ffffff' });
  core.data.kind = 'Core';
  setEffect(core, 'glow', { enabled: true, color: '#ffa72a', opacity: 0.9, x: 0, y: 0, blur: 40 });
  const ringPath = new Path.Circle({ center: [cx, cy], radius: 300, insert: false });
  ringPath.rotate(-90, [cx, cy]);
  const label = new PointText({ point: [0, 0], content: 'CODEXUS VECTOR  DESIGN WITHOUT LIMITS', fontFamily: 'Montserrat', fontWeight: '700', fontSize: 34, fillColor: '#ffd9a8', insert: false });
  const ring = textAlongPath(label, ringPath, { align: 'center' });
  emblem.addChild(ring);
  const ang = ring.bounds.center.subtract(new Point(cx, cy)).angle;
  ring.rotate(-90 - ang, new Point(cx, cy));
  ring.data.kind = 'Text on path';

  brand.activate();
  editor.doc.activeArtboard = 0;
  editor.doc.name = 'Sunset Poster';
  history.reset();
  editor.fitArtboard();
  editor.emit('doc');
  editor.emit('layers');
}
