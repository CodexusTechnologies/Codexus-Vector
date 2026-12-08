// Modal dialogs, toasts and the command palette.
import { editor } from '../core/editor.js';
import { icon } from './icons.js';

export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
  });
  children.flat().forEach((c) => { if (c !== null && c !== undefined) n.append(c instanceof Node ? c : document.createTextNode(String(c))); });
  return n;
}

export function field(label, type = 'text', value = '', extra = {}) {
  const input = type === 'select'
    ? el('select', {}, ...(extra.options || []).map((o) => el('option', { value: o.value ?? o, selected: (o.value ?? o) === value }, o.label ?? o)))
    : el('input', { type, value, ...extra });
  const row = el('label', { class: 'field' }, el('span', {}, label), input);
  return { row, input };
}

export function openDialog({ title, body = [], buttons = [{ label: 'Close', primary: true }], wide = false, className = '' }) {
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
      const primary = buttons.find((b) => b.primary);
      if (primary) { e.preventDefault(); if (primary.onClick && primary.onClick() === false) return; close(); }
    }
  };
  const footer = el('div', { class: 'modal-footer' }, ...buttons.map((b) => el('button', {
    class: `btn ${b.primary ? 'btn-primary' : ''}`,
    onClick: () => { if (b.onClick && b.onClick() === false) return; close(); }
  }, b.label)));
  const modal = el('div', { class: `modal ${wide ? 'modal-wide' : ''} ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('div', { class: 'modal-header' }, el('h2', {}, title), el('button', { class: 'icon-btn', title: 'Close', html: icon('close', 18), onClick: close })),
    el('div', { class: 'modal-body' }, ...body),
    buttons.length ? footer : null
  );
  const backdrop = el('div', { class: 'modal-backdrop', onMousedown: (e) => { if (e.target === backdrop) close(); } }, modal);
  document.body.appendChild(backdrop);
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => { const f = modal.querySelector('input,select,textarea'); if (f) f.focus(); }, 30);
  return { close, modal };
}

let toastTimer;
export function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = el('div', { id: 'toast', role: 'status' }); document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}
editor.on('toast', toast);
