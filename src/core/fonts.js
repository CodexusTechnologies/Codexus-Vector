// Bundled fonts: registration for on screen rendering and glyph outlines for
// Create Outlines, Text on Path and faithful PNG, JPG, PDF and SVG export.
import opentype from 'opentype.js';
import { FONT_FILES } from './fontfiles.js';
import { editor, paper } from './editor.js';

export const BUNDLED_FAMILIES = [...new Set(FONT_FILES.map((f) => f.family))];
export const SYSTEM_FAMILIES = ['Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'Tahoma', 'Impact', 'Segoe UI', 'system-ui'];

const parsed = new Map();

function dataUrlToBuffer(url) {
  const b64 = url.slice(url.indexOf(',') + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export async function registerFonts() {
  if (typeof FontFace === 'undefined') return;
  await Promise.all(FONT_FILES.map(async (f) => {
    try {
      const face = new FontFace(f.family, `url(${f.url})`, { weight: String(f.weight), style: 'normal' });
      document.fonts.add(face);
      await face.load();
    } catch (err) { console.warn('Font failed to load', f.family, f.weight, err); }
  }));
  editor.view && editor.view.update();
  editor.emit('fonts');
}

export function primaryFamily(fontFamily) {
  return String(fontFamily || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
}

export function isBundled(fontFamily) {
  return BUNDLED_FAMILIES.includes(primaryFamily(fontFamily));
}

// Closest bundled face for any family and weight.
function resolveFace(fontFamily, weight) {
  let fam = primaryFamily(fontFamily);
  if (!BUNDLED_FAMILIES.includes(fam)) {
    const f = String(fontFamily).toLowerCase();
    if (/mono|courier|consol/.test(f)) fam = 'JetBrains Mono';
    else if (/serif|georgia|times|garamond|palatino/.test(f) && !/sans/.test(f)) fam = 'Roboto Slab';
    else fam = 'Inter';
  }
  const w = weight === 'bold' ? 700 : weight === 'normal' ? 400 : parseInt(weight, 10) || 400;
  const faces = FONT_FILES.filter((x) => x.family === fam);
  faces.sort((a, b) => Math.abs(a.weight - w) - Math.abs(b.weight - w));
  return faces[0];
}

export function getFont(fontFamily, weight) {
  const face = resolveFace(fontFamily, weight);
  const key = `${face.family}:${face.weight}`;
  if (!parsed.has(key)) parsed.set(key, opentype.parse(dataUrlToBuffer(face.url)));
  return parsed.get(key);
}

// Simple, robust layout: one glyph per character with pair kerning.
// (Complex shaping is avoided because some OpenType tables are not supported by the parser.)
function layout(font, text, size) {
  const scale = size / font.unitsPerEm;
  const glyphs = [...text].map((ch) => font.charToGlyph(ch));
  const advances = glyphs.map((g, i) => {
    let adv = (g.advanceWidth || 0) * scale;
    if (i < glyphs.length - 1) { try { adv += font.getKerningValue(g, glyphs[i + 1]) * scale; } catch { /* no kerning */ } }
    return adv;
  });
  return { glyphs, advances, width: advances.reduce((a, b) => a + b, 0) };
}

function lineWidth(font, text, size) {
  return layout(font, text, size).width;
}

function linePathData(font, text, x, y, size) {
  const { glyphs, advances } = layout(font, text, size);
  let cx = x;
  const parts = [];
  glyphs.forEach((g, i) => {
    const d = g.getPath(cx, y, size).toPathData(3);
    if (d) parts.push(d);
    cx += advances[i];
  });
  return parts.join(' ');
}

// Convert one PointText to a CompoundPath with identical placement and style.
export function textToOutlines(text) {
  const font = getFont(text.fontFamily, text.fontWeight);
  const size = text.fontSize;
  const leading = text.leading || size * 1.2;
  const lines = String(text.content).split(/\r\n|\n|\r/);
  const parts = [];
  lines.forEach((line, i) => {
    if (!line) return;
    const w = lineWidth(font, line, size);
    const x = text.justification === 'center' ? -w / 2 : text.justification === 'right' ? -w : 0;
    const d = linePathData(font, line, x, i * leading, size);
    if (d) parts.push(d);
  });
  const cp = new paper.CompoundPath({ pathData: parts.join(' '), insert: false });
  cp.transform(text.matrix);
  cp.fillColor = text.fillColor;
  cp.strokeColor = text.strokeColor;
  cp.strokeWidth = text.strokeColor ? text.strokeWidth : 0;
  cp.opacity = text.opacity;
  cp.blendMode = text.blendMode;
  cp.fillRule = 'nonzero';
  cp.data = { ...text.data, kind: `Outlined text: ${String(text.content).slice(0, 24)}` };
  if (text.name) cp.name = text.name;
  return cp;
}

// Replace every PointText inside root (in place). Returns the number converted.
export function outlineAllText(root) {
  const texts = root instanceof paper.PointText ? [root] : root.getItems({ class: paper.PointText });
  texts.forEach((t) => {
    if (!t.content || !String(t.content).trim()) { t.remove(); return; }
    const cp = textToOutlines(t);
    cp.insertAbove(t);
    t.remove();
  });
  return texts.length;
}

// Place glyph outlines along a path. Returns a Group of glyphs.
export function textAlongPath(text, path, { align = 'start', offset = 0, flip = false } = {}) {
  const font = getFont(text.fontFamily, text.fontWeight);
  const size = text.fontSize;
  const content = String(text.content).replace(/\s*\n\s*/g, ' ');
  const { glyphs, advances: widths } = layout(font, content, size);
  const total = widths.reduce((a, b) => a + b, 0);
  const work = path.clone({ insert: false });
  if (flip) work.reverse();
  const len = work.length;
  let pos = align === 'center' ? (len - total) / 2 : align === 'end' ? len - total : 0;
  pos += offset;
  const group = new paper.Group({ insert: false });
  glyphs.forEach((g, i) => {
    const mid = pos + widths[i] / 2;
    if (mid >= 0 && mid <= len) {
      const d = g.getPath(-widths[i] / 2, 0, size).toPathData(3);
      if (d) {
        const gp = new paper.CompoundPath({ pathData: d, insert: false });
        const pt = work.getPointAt(mid);
        const tan = work.getTangentAt(mid);
        gp.rotate(tan.angle, new paper.Point(0, 0));
        gp.translate(pt);
        gp.fillColor = text.fillColor;
        gp.strokeColor = text.strokeColor;
        gp.strokeWidth = text.strokeColor ? text.strokeWidth : 0;
        group.addChild(gp);
      }
    }
    pos += widths[i];
  });
  group.data.kind = `Text on path: ${content.slice(0, 24)}`;
  return group;
}

// CSS for embedding bundled fonts inside exported SVG files.
export function fontFaceCSS(families) {
  return FONT_FILES.filter((f) => families.has(f.family))
    .map((f) => `@font-face{font-family:'${f.family}';font-weight:${f.weight};src:url(${f.url}) format('woff');}`)
    .join('');
}
