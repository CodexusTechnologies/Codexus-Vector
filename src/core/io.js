// Import and export: native .cxv documents, SVG, PNG, JPG, PDF and images.
import { editor, paper, sortByZ } from './editor.js';
import { outlineAllText, isBundled, primaryFamily, fontFaceCSS } from './fonts.js';
import { svgEffects } from './effects.js';
import { zipSync, strToU8 } from 'fflate';
import { serialize, deserialize, history, scheduleAutosave } from './document.js';
import { saveFile, pickFile } from './platform.js';
import { jsPDF } from 'jspdf';
import 'svg2pdf.js';

const safeName = (n) => (n || 'Untitled').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Untitled';

// Export pipeline -------------------------------------------------------------------
// Artwork is cloned into a detached group, text is converted to outlines (or bundled
// fonts are embedded), effects become SVG filters, and the result is framed by the
// chosen artboard. Every format (SVG, PNG, JPG, WebP, PDF) is produced from this SVG.

function exportGroup({ selectionOnly = false, outlineText = false } = {}) {
  const g = new paper.Group({ insert: false });
  if (selectionOnly && editor.selection.length) {
    sortByZ(editor.selection).forEach((it) => g.addChild(it.clone({ insert: false })));
  } else {
    editor.userLayers().forEach((l) => {
      if (!l.visible) return;
      const lg = new paper.Group({ insert: false });
      lg.name = l.name;
      lg.opacity = l.opacity;
      lg.blendMode = l.blendMode;
      l.children.forEach((c) => { if (c.visible) lg.addChild(c.clone({ insert: false })); });
      g.addChild(lg);
    });
  }
  g.getItems({ match: (i) => !i.visible }).forEach((i) => i.remove());
  if (outlineText) outlineAllText(g);
  return g;
}

export function exportSVGElement({ background = true, selectionOnly = false, outlineText = false, artboard = null } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const ab = artboard || editor.doc.artboard;
  const g = exportGroup({ selectionOnly, outlineText });
  const families = new Set();
  g.getItems({ class: paper.PointText }).forEach((t) => { if (isBundled(t.fontFamily)) families.add(primaryFamily(t.fontFamily)); });
  const node = g.exportSVG({ asString: false, matchShapes: true });
  const rect = selectionOnly && editor.selection.length ? editor.selectionBounds() : editor.artboardRect(ab);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `${rect.x} ${rect.y} ${rect.width} ${rect.height}`);
  svg.setAttribute('width', rect.width);
  svg.setAttribute('height', rect.height);
  if (node.nodeName.toLowerCase() === 'svg') [...node.childNodes].forEach((c) => svg.appendChild(c)); else svg.appendChild(node);
  if (families.size) {
    const style = document.createElementNS(NS, 'style');
    style.textContent = fontFaceCSS(families);
    svg.insertBefore(style, svg.firstChild);
  }
  svgEffects(svg);
  if (background && !ab.transparent && !selectionOnly) {
    const bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('x', rect.x); bg.setAttribute('y', rect.y);
    bg.setAttribute('width', rect.width); bg.setAttribute('height', rect.height);
    bg.setAttribute('fill', ab.background || '#ffffff');
    const defs = svg.querySelector('defs');
    const firstArt = [...svg.childNodes].find((c) => c.nodeName !== 'defs' && c.nodeName !== 'style');
    svg.insertBefore(bg, firstArt || null);
    if (defs && defs.nextSibling === bg) { /* already ordered */ }
  }
  svg.querySelectorAll('[data-paper-data],[data-paper-layer]').forEach((n) => { n.removeAttribute('data-paper-data'); n.removeAttribute('data-paper-layer'); });
  svg.setAttribute('xmlns', NS);
  svg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  return svg;
}

export function exportSVGString(opts) {
  const svg = exportSVGElement(opts);
  const comment = '<!-- Created with Codexus Vector by Codexus Technologies -->\n';
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + comment + new XMLSerializer().serializeToString(svg);
}

export async function renderRaster({ scale = 2, type = 'image/png', background = true, quality = 0.92, artboard = null, selectionOnly = false } = {}) {
  const solid = type === 'image/jpeg';
  const svgString = exportSVGString({ background: background || solid, outlineText: true, artboard, selectionOnly });
  const ab = artboard || editor.doc.artboard;
  const rect = selectionOnly && editor.selection.length ? editor.selectionBounds() : editor.artboardRect(ab);
  const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not render the artwork.'));
      i.src = url;
    });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(rect.width * scale));
    c.height = Math.max(1, Math.round(rect.height * scale));
    const ctx = c.getContext('2d');
    if (solid) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((resolve) => c.toBlob(resolve, type, quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function blobToDataURL(blob) {
  return new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
}

export async function renderPDF(boards = [editor.doc.artboard]) {
  let doc = null;
  for (const ab of boards) {
    const w = ab.width * 0.75, h = ab.height * 0.75;
    const orientation = w > h ? 'landscape' : 'portrait';
    if (!doc) {
      doc = new jsPDF({ orientation, unit: 'pt', format: [w, h], compress: true });
      doc.setProperties({ title: editor.doc.name, creator: 'Codexus Vector', author: 'Codexus Vector' });
    } else {
      doc.addPage([w, h], orientation);
    }
    const svg = exportSVGElement({ background: true, outlineText: true, artboard: ab });
    const hasFx = !!svg.querySelector('filter');
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0;';
    holder.appendChild(svg);
    document.body.appendChild(holder);
    try {
      if (hasFx) throw new Error('Effects need the high resolution path');
      await doc.svg(svg, { x: 0, y: 0, width: w, height: h });
    } catch (err) {
      const blob = await renderRaster({ scale: 3, artboard: ab });
      doc.addImage(await blobToDataURL(blob), 'PNG', 0, 0, w, h);
    } finally {
      holder.remove();
    }
  }
  return doc.output('blob');
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export async function exportAs(format, opts = {}) {
  const base = safeName(editor.doc.name);
  const boards = opts.allArtboards ? editor.doc.artboards : [editor.doc.artboard];
  const multi = boards.length > 1;
  const fileBase = (ab) => (multi ? `${base} ${safeName(ab.name)}` : base);
  const scaleTag = opts.scale && opts.scale !== 1 ? `@${opts.scale}x` : '';
  try {
    if (format === 'pdf') {
      await saveFile(`${base}.pdf`, await renderPDF(boards), 'application/pdf');
    } else {
      const files = [];
      for (const ab of boards) {
        if (format === 'svg') {
          files.push([`${fileBase(ab)}.svg`, exportSVGString({ background: opts.background !== false, selectionOnly: opts.selectionOnly, outlineText: !!opts.outlineText, artboard: ab })]);
        } else {
          const blob = await renderRaster({ scale: opts.scale || 1, type: MIME[format], background: opts.background !== false, quality: opts.quality || 0.92, artboard: ab, selectionOnly: opts.selectionOnly });
          files.push([`${fileBase(ab)}${scaleTag}.${format}`, blob]);
        }
      }
      if (files.length === 1) {
        await saveFile(files[0][0], files[0][1], format === 'svg' ? 'image/svg+xml' : MIME[format]);
      } else {
        const entries = {};
        for (const [name, data] of files) {
          entries[name] = typeof data === 'string' ? strToU8(data) : new Uint8Array(await data.arrayBuffer());
        }
        await saveFile(`${base} artboards.zip`, new Blob([zipSync(entries)], { type: 'application/zip' }), 'application/zip');
      }
    }
    editor.emit('toast', `Exported ${format.toUpperCase()}${multi ? ` (${boards.length} artboards)` : ''}`);
  } catch (err) {
    console.error(err);
    editor.emit('toast', `Export failed: ${err.message}`);
  }
}

// Native documents ---------------------------------------------------------------
export async function saveDocument({ saveAs = false } = {}) {
  const json = JSON.stringify(serialize());
  const res = await saveFile(`${safeName(editor.doc.name)}.cxv`, json, 'application/json', { handle: editor.fileHandle, forcePicker: saveAs });
  if (res.saved) {
    if (res.handle) {
      editor.fileHandle = res.handle;
      if (res.handle.name) editor.doc.name = res.handle.name.replace(/\.cxv$/i, '');
    }
    editor.dirty = false;
    editor.emit('doc');
    editor.emit('toast', 'Document saved');
  }
}

export async function openDocument() {
  const file = await pickFile('.cxv,.svg,.json,image/svg+xml,image/png,image/jpeg,image/webp,image/gif');
  if (file) await openFileObject(file);
}

export async function openFileObject(file, { asNew = true } = {}) {
  const name = file.name || 'Untitled';
  const lower = name.toLowerCase();
  try {
    if (lower.endsWith('.cxv') || lower.endsWith('.json')) {
      const data = JSON.parse(await file.text());
      deserialize(data);
      editor.doc.name = data.name || name.replace(/\.(cxv|json)$/i, '');
      editor.fileHandle = null;
      history.reset();
      scheduleAutosave();
      editor.emit('doc');
      editor.emit('toast', `Opened ${name}`);
    } else if (lower.endsWith('.svg') || file.type === 'image/svg+xml') {
      importSVGText(await file.text(), name, { fitArtboard: asNew && isDocumentEmpty() });
    } else if (file.type.startsWith('image/')) {
      await placeImage(file);
    } else {
      editor.emit('toast', `Unsupported file: ${name}`);
    }
  } catch (err) {
    console.error(err);
    editor.emit('toast', `Could not open ${name}: ${err.message}`);
  }
}

export function openDocumentText(text, name = 'Untitled.cxv') {
  return openFileObject(new File([text], name, { type: name.endsWith('.svg') ? 'image/svg+xml' : 'application/json' }));
}

function isDocumentEmpty() {
  return editor.userLayers().every((l) => l.children.length === 0);
}

function svgSize(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  const vb = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  const w = parseFloat(root.getAttribute('width')) || vb[2] || 800;
  const h = parseFloat(root.getAttribute('height')) || vb[3] || 600;
  return { w, h };
}

export function importSVGText(text, name = 'Imported SVG', { fitArtboard = false, at = null } = {}) {
  const layer = editor.drawingLayer();
  if (!layer) return null;
  // Embedded font files are not needed for editing (text keeps its family name).
  const clean = String(text).replace(/@font-face\s*{[^}]*}/g, '');
  const item = editor.project.importSVG(clean, { insert: false, expandShapes: true, applyMatrix: true });
  if (!item) { editor.emit('toast', 'That SVG could not be read'); return null; }
  // Paper wraps the root in a clip group sized to the viewBox. Unwrap it for easy editing.
  if (item.clipped && item.children[0] && item.children[0].clipMask) {
    item.children[0].remove();
    item.clipped = false;
  }
  item.data.kind = name.replace(/\.svg$/i, '') || 'Imported SVG';
  layer.addChild(item);
  if (fitArtboard) {
    const { w, h } = svgSize(text);
    Object.assign(editor.doc.artboard, { x: 0, y: 0, width: Math.round(w), height: Math.round(h) });
    editor.doc.name = name.replace(/\.svg$/i, '');
    editor.fitArtboard();
    editor.emit('doc');
  } else {
    item.position = at || editor.artboardRect().center;
  }
  editor.select(item);
  history.commit('Import SVG');
  editor.emit('toast', `Imported ${name}`);
  return item;
}

export function placeImage(file, at = null) {
  return new Promise((resolve) => {
    const layer = editor.drawingLayer();
    if (!layer) return resolve(null);
    const fr = new FileReader();
    fr.onload = () => {
      const raster = new paper.Raster({ source: fr.result, insert: false });
      raster.data.kind = file.name || 'Image';
      raster.onLoad = () => {
        raster.onLoad = null; // run once: later source reloads must not re-insert the image
        const { width, height } = editor.doc.artboard;
        const maxW = width * 0.8, maxH = height * 0.8;
        if (!at) at = editor.artboardRect().center;
        const s = Math.min(1, maxW / raster.width, maxH / raster.height);
        raster.scale(s);
        raster.position = at || editor.view.center;
        layer.addChild(raster);
        editor.select(raster);
        history.commit('Place image');
        resolve(raster);
      };
    };
    fr.readAsDataURL(file);
  });
}
