// Import and export: native .cxv documents, SVG, PNG, JPG, PDF and images.
import { editor, paper } from './editor.js';
import { serialize, deserialize, history, scheduleAutosave } from './document.js';
import { saveFile, pickFile } from './platform.js';
import { drawOverlay } from './render.js';
import { jsPDF } from 'jspdf';
import 'svg2pdf.js';

const safeName = (n) => (n || 'Untitled').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Untitled';

// SVG ---------------------------------------------------------------------------
export function exportSVGElement({ background = true, selectionOnly = false } = {}) {
  const { width, height, background: bg, transparent } = editor.doc.artboard;
  editor.overlay.removeChildren();
  const hiddenSel = editor.project.selectedItems;
  editor.project.deselectAll();
  let svg;
  if (selectionOnly && editor.selection.length) {
    const b = editor.selectionBounds();
    const g = new paper.Group({ insert: false });
    editor.selection.forEach((it) => g.addChild(it.clone({ insert: false })));
    const node = g.exportSVG({ asString: false, matchShapes: true });
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `${b.x} ${b.y} ${b.width} ${b.height}`);
    svg.setAttribute('width', b.width); svg.setAttribute('height', b.height);
    if (node.nodeName.toLowerCase() === 'svg') [...node.childNodes].forEach((c) => svg.appendChild(c)); else svg.appendChild(node);
  } else {
    svg = editor.project.exportSVG({ asString: false, matchShapes: true, bounds: new paper.Rectangle(0, 0, width, height) });
    const ovl = svg.querySelector('[id="__overlay"]');
    if (ovl) ovl.remove();
    editor.userLayers().forEach((l) => {
      if (!l.visible) svg.querySelectorAll(`[id="${CSS.escape(l.name)}"]`).forEach((n) => n.remove());
    });
    if (background && !transparent) {
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', 0); rect.setAttribute('y', 0);
      rect.setAttribute('width', width); rect.setAttribute('height', height);
      rect.setAttribute('fill', bg || '#ffffff');
      const defs = svg.querySelector('defs');
      svg.insertBefore(rect, defs ? defs.nextSibling : svg.firstChild);
    }
  }
  svg.querySelectorAll('[data-paper-data],[data-paper-layer]').forEach((n) => { n.removeAttribute('data-paper-data'); n.removeAttribute('data-paper-layer'); });
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  hiddenSel.forEach((i) => { i.selected = true; });
  editor.syncPaperSelection();
  drawOverlay();
  return svg;
}

export function exportSVGString(opts) {
  const svg = exportSVGElement(opts);
  const comment = '<!-- Created with Codexus Vector by Codexus Technologies -->\n';
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + comment + new XMLSerializer().serializeToString(svg);
}

export async function renderRaster({ scale = 2, type = 'image/png', background = true, quality = 0.92 } = {}) {
  const { width, height } = editor.doc.artboard;
  const svgString = exportSVGString({ background: background || type === 'image/jpeg' });
  const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not render the artwork.'));
      i.src = url;
    });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(width * scale));
    c.height = Math.max(1, Math.round(height * scale));
    const ctx = c.getContext('2d');
    if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((resolve) => c.toBlob(resolve, type, quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function renderPDF() {
  const { width, height } = editor.doc.artboard;
  const doc = new jsPDF({ orientation: width > height ? 'landscape' : 'portrait', unit: 'pt', format: [width * 0.75, height * 0.75], compress: true });
  doc.setProperties({ title: editor.doc.name, creator: 'Codexus Vector', author: 'Codexus Vector' });
  const svg = exportSVGElement({ background: true });
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-99999px;top:0;';
  holder.appendChild(svg);
  document.body.appendChild(holder);
  try {
    await doc.svg(svg, { x: 0, y: 0, width: width * 0.75, height: height * 0.75 });
  } catch (err) {
    console.warn('Vector PDF failed, embedding a high resolution image instead.', err);
    const blob = await renderRaster({ scale: 3 });
    const dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
    doc.addImage(dataUrl, 'PNG', 0, 0, width * 0.75, height * 0.75);
  } finally {
    holder.remove();
  }
  return doc.output('blob');
}

export async function exportAs(format, opts = {}) {
  const base = safeName(editor.doc.name);
  try {
    if (format === 'svg') {
      await saveFile(`${base}.svg`, exportSVGString({ background: opts.background !== false, selectionOnly: opts.selectionOnly }), 'image/svg+xml');
    } else if (format === 'png') {
      await saveFile(`${base}${opts.scale && opts.scale !== 1 ? '@' + opts.scale + 'x' : ''}.png`, await renderRaster({ scale: opts.scale || 1, background: opts.background !== false }), 'image/png');
    } else if (format === 'jpg') {
      await saveFile(`${base}.jpg`, await renderRaster({ scale: opts.scale || 1, type: 'image/jpeg', quality: opts.quality || 0.92 }), 'image/jpeg');
    } else if (format === 'pdf') {
      await saveFile(`${base}.pdf`, await renderPDF(), 'application/pdf');
    }
    editor.emit('toast', `Exported ${format.toUpperCase()}`);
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
  const item = editor.project.importSVG(text, { insert: false, expandShapes: false, applyMatrix: true });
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
    editor.doc.artboard.width = Math.round(w);
    editor.doc.artboard.height = Math.round(h);
    editor.doc.name = name.replace(/\.svg$/i, '');
    editor.fitArtboard();
    editor.emit('doc');
  } else {
    item.position = at || editor.view.center;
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
        const { width, height } = editor.doc.artboard;
        const maxW = width * 0.8, maxH = height * 0.8;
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
