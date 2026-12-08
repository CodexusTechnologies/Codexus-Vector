// Application dialogs: welcome, new document, setup, export, shortcuts, about, command palette.
import { editor } from '../core/editor.js';
import { PRESETS, newDocument, history } from '../core/document.js';
import { commands, run, keyLabel } from '../core/commands.js';
import { exportAs, openDocument } from '../core/io.js';
import { renderUnder } from '../core/render.js';
import { platform } from '../core/platform.js';
import { openDialog, field, el } from './dialogs.js';
import { icon } from './icons.js';

export const VERSION = '1.1.0';

function presetGrid(onPick, current) {
  const grid = el('div', { class: 'preset-grid' });
  PRESETS.forEach((p) => {
    const ratio = p.width / p.height;
    const w = ratio >= 1 ? 44 : 44 * ratio, h = ratio >= 1 ? 44 / ratio : 44;
    const b = el('button', { class: `preset ${current && current.width === p.width && current.height === p.height ? 'on' : ''}` },
      el('span', { class: 'preset-shape', style: `width:${w}px;height:${h}px` }),
      el('span', { class: 'preset-name' }, p.name),
      el('span', { class: 'preset-size' }, `${p.width} × ${p.height}`));
    b.addEventListener('click', () => { grid.querySelectorAll('.preset').forEach((x) => x.classList.remove('on')); b.classList.add('on'); onPick(p); });
    grid.append(b);
  });
  return grid;
}

function docDialog(mode) {
  const ab = editor.doc.artboard;
  const isNew = mode === 'new';
  const name = field('Name', 'text', isNew ? 'Untitled' : editor.doc.name);
  const w = field('Width (px)', 'number', isNew ? 1080 : ab.width, { min: 1, max: 20000 });
  const h = field('Height (px)', 'number', isNew ? 1080 : ab.height, { min: 1, max: 20000 });
  const bg = field('Background', 'color', isNew ? '#ffffff' : ab.background);
  const tr = el('input', { type: 'checkbox', checked: isNew ? false : ab.transparent });
  const grid = presetGrid((p) => { w.input.value = p.width; h.input.value = p.height; if (isNew && name.input.value === 'Untitled') name.input.value = p.name; }, isNew ? { width: 1080, height: 1080 } : ab);
  openDialog({
    title: isNew ? 'New document' : 'Document setup',
    wide: true,
    body: [grid, el('div', { class: 'form-grid' }, name.row, w.row, h.row, bg.row, el('label', { class: 'field field-check' }, tr, el('span', {}, 'Transparent background')))],
    buttons: [{ label: 'Cancel' }, {
      label: isNew ? 'Create' : 'Apply', primary: true, onClick: () => {
        const opts = { name: name.input.value.trim() || 'Untitled', width: Math.max(1, Math.round(+w.input.value || 1080)), height: Math.max(1, Math.round(+h.input.value || 1080)), background: bg.input.value, transparent: tr.checked };
        if (isNew) newDocument(opts);
        else {
          editor.doc.name = opts.name;
          Object.assign(editor.doc.artboard, { width: opts.width, height: opts.height, background: opts.background, transparent: opts.transparent });
          renderUnder(); editor.fitArtboard(); history.commit('Document setup'); editor.emit('doc');
        }
      }
    }]
  });
}

function exportDialog() {
  let format = 'png';
  let scale = 2;
  const formats = [['png', 'PNG', 'Pixel perfect image with transparency'], ['jpg', 'JPG', 'Small photo style image'], ['webp', 'WebP', 'Modern web image, very small files'], ['svg', 'SVG', 'Scalable vector for web and print'], ['pdf', 'PDF', 'Vector document, one page per artboard']];
  const fmtWrap = el('div', { class: 'export-formats' });
  const scaleRow = el('div', { class: 'prop-row' });
  const bgCheck = el('input', { type: 'checkbox', checked: !editor.doc.artboard.transparent });
  const selOnly = el('input', { type: 'checkbox', checked: false, disabled: !editor.selection.length });
  const allBoards = el('input', { type: 'checkbox', checked: false, disabled: editor.doc.artboards.length < 2 });
  const outlines = el('input', { type: 'checkbox', checked: false });
  const renderScale = () => {
    scaleRow.innerHTML = '';
    scaleRow.style.display = ['png', 'jpg', 'webp'].includes(format) ? '' : 'none';
    scaleRow.append(el('span', {}, 'Scale'), ...[0.5, 1, 2, 3, 4].map((s) => el('button', { class: `chip ${s === scale ? 'on' : ''}`, onClick: () => { scale = s; renderScale(); } }, `${s}x`)));
    const { width, height } = editor.doc.artboard;
    scaleRow.append(el('span', { class: 'muted' }, `${Math.round(width * scale)} × ${Math.round(height * scale)} px`));
  };
  formats.forEach(([id, label, desc]) => {
    const b = el('button', { class: `export-format ${id === format ? 'on' : ''}` }, el('b', {}, label), el('span', {}, desc));
    b.addEventListener('click', () => { format = id; fmtWrap.querySelectorAll('.export-format').forEach((x) => x.classList.remove('on')); b.classList.add('on'); renderScale(); });
    fmtWrap.append(b);
  });
  renderScale();
  openDialog({
    title: 'Export artwork',
    wide: true,
    body: [fmtWrap, scaleRow,
      el('label', { class: 'field field-check' }, bgCheck, el('span', {}, 'Include artboard background')),
      el('label', { class: 'field field-check' }, selOnly, el('span', {}, 'Selection only')),
      el('label', { class: 'field field-check' }, allBoards, el('span', {}, `All artboards (${editor.doc.artboards.length}), as one PDF or a zip of files`)),
      el('label', { class: 'field field-check' }, outlines, el('span', {}, 'Convert text to outlines in SVG (fonts are embedded otherwise)'))],
    buttons: [{ label: 'Cancel' }, { label: 'Export', primary: true, onClick: () => { exportAs(format, { scale, background: bgCheck.checked, selectionOnly: selOnly.checked, allArtboards: allBoards.checked && !selOnly.checked, outlineText: outlines.checked }); } }]
  });
}

function shortcutsDialog() {
  const groups = { Tools: 'tool.', File: 'file.', Edit: 'edit.', Object: 'object.', Arrange: 'arrange.', Path: 'path.', View: 'view.', Help: 'help.' };
  const body = el('div', { class: 'shortcut-cols' });
  Object.entries(groups).forEach(([g, prefix]) => {
    const rows = Object.values(commands).filter((c) => c.id.startsWith(prefix) && c.key);
    if (!rows.length) return;
    body.append(el('div', { class: 'shortcut-group' }, el('h3', {}, g), ...rows.map((c) => el('div', { class: 'shortcut' }, el('span', {}, c.label), el('kbd', {}, keyLabel(c.key))))));
  });
  body.append(el('div', { class: 'shortcut-group' }, el('h3', {}, 'Canvas'),
    ...[['Pan', 'Space + drag'], ['Zoom', `${keyLabel('Mod')} + wheel or pinch`], ['Nudge', 'Arrow keys'], ['Big nudge', 'Shift + arrows'], ['Duplicate while moving', 'Alt + drag'], ['Constrain', 'Shift']].map(([a, b]) => el('div', { class: 'shortcut' }, el('span', {}, a), el('kbd', {}, b)))));
  openDialog({ title: 'Keyboard shortcuts', wide: true, body: [body] });
}

function aboutDialog() {
  openDialog({
    title: 'About Codexus Vector',
    body: [el('div', { class: 'about' },
      el('img', { src: './icon.png', width: 96, height: 96, alt: 'Codexus Vector icon' }),
      el('h3', {}, 'Codexus Vector'),
      el('p', {}, `Version ${VERSION} · ${platform.name}`),
      el('p', {}, 'Professional vector design for every screen you own.'),
      el('p', { class: 'muted' }, '© 2026 Codexus Technologies. All rights reserved.'))]
  });
}

function paletteDialog() {
  const input = el('input', { class: 'palette-input', placeholder: 'Type a command…' });
  const list = el('div', { class: 'palette-list' });
  let idx = 0;
  let items = [];
  const render = () => {
    const q = input.value.toLowerCase().trim();
    items = Object.values(commands).filter((c) => !q || c.label.toLowerCase().includes(q) || c.id.includes(q))
      .map((c) => ({ ...c, off: c.enabled ? !c.enabled() : false }))
      .sort((a, b) => a.off - b.off).slice(0, 60);
    idx = Math.min(idx, Math.max(0, items.length - 1));
    list.innerHTML = '';
    items.forEach((c, i) => {
      const row = el('button', { class: `palette-row ${i === idx ? 'on' : ''} ${c.off ? 'off' : ''}`, title: c.off ? 'Select objects first' : '', onClick: () => { if (c.off) return; dlg.close(); run(c.id); } }, el('span', {}, c.label), el('kbd', {}, keyLabel(c.key)));
      list.append(row);
    });
    const on = list.querySelector('.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => { idx = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { idx = Math.min(items.length - 1, idx + 1); render(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); render(); e.preventDefault(); }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const c = items[idx]; if (c && c.off) return; dlg.close(); if (c) run(c.id); }
  });
  const dlg = openDialog({ title: 'Command palette', body: [input, list], buttons: [], className: 'palette' });
  render();
}

export function welcomeDialog() {
  const recent = el('div', { class: 'welcome-actions' },
    el('button', { class: 'welcome-card', onClick: () => { dlg.close(); docDialog('new'); } }, el('span', { html: icon('file', 28) }), el('b', {}, 'New document'), el('span', {}, 'Pick a size and start drawing')),
    el('button', { class: 'welcome-card', onClick: () => { dlg.close(); openDocument(); } }, el('span', { html: icon('folder', 28) }), el('b', {}, 'Open file'), el('span', {}, 'Codexus, SVG or image files')),
    el('button', { class: 'welcome-card', onClick: () => { dlg.close(); run('file.sample'); } }, el('span', { html: icon('sparkle', 28) }), el('b', {}, 'Explore a sample'), el('span', {}, 'Layered poster ready to edit'))
  );
  const grid = presetGrid((p) => { dlg.close(); newDocument({ name: p.name, width: p.width, height: p.height }); });
  const dlg = openDialog({
    title: 'Welcome to Codexus Vector',
    wide: true,
    className: 'welcome',
    body: [el('p', { class: 'lead' }, 'Create logos, illustrations, icons, posters and interfaces with precise vector tools.'), recent, el('h3', { class: 'sub' }, 'Start from a size'), grid],
    buttons: [{ label: 'Continue with a blank canvas', primary: true }]
  });
}

export function initAppDialogs() {
  editor.on('dialog', (name) => {
    if (name === 'new') docDialog('new');
    if (name === 'setup') docDialog('setup');
    if (name === 'export') exportDialog();
    if (name === 'shortcuts') shortcutsDialog();
    if (name === 'about') aboutDialog();
    if (name === 'palette') paletteDialog();
    if (name === 'welcome') welcomeDialog();
  });
}
