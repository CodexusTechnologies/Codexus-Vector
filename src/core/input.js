// Pointer, stylus, touch, wheel and gesture handling for the canvas.
import { editor, paper } from './editor.js';
import { history } from './document.js';
import { renderRulers } from './render.js';

const pointers = new Map();
let gesture = null;
let active = null; // current pointer drag state
let lastDown = { time: 0, x: 0, y: 0 };
let spacePan = false;

export function setTool(name) {
  const prev = editor.tools[editor.toolName];
  if (prev && prev.deactivate) prev.deactivate();
  editor.toolName = name;
  const tool = editor.tools[name];
  if (tool && tool.activate) tool.activate();
  editor.syncPaperSelection();
  updateCursor();
  editor.emit('tool', name);
  editor.emit('selection');
}

export function updateCursor(override) {
  const tool = editor.tools[editor.toolName];
  const c = override || (spacePan ? 'grab' : (tool && tool.cursor) || 'default');
  editor.stage.style.cursor = c;
}

function makeEvent(ev, type) {
  const rect = editor.canvas.getBoundingClientRect();
  const viewPoint = new paper.Point(ev.clientX - rect.left, ev.clientY - rect.top);
  const point = editor.view.viewToProject(viewPoint);
  const e = {
    type,
    point,
    viewPoint,
    event: ev,
    pointerType: ev.pointerType || 'mouse',
    pressure: ev.pressure || 0.5,
    modifiers: { shift: ev.shiftKey, alt: ev.altKey, ctrl: ev.ctrlKey || ev.metaKey, command: ev.metaKey || ev.ctrlKey },
    button: ev.button
  };
  if (active) {
    e.downPoint = active.downPoint;
    e.lastPoint = active.lastPoint;
    e.delta = point.subtract(active.lastPoint);
    e.totalDelta = point.subtract(active.downPoint);
    e.viewDelta = viewPoint.subtract(active.lastView);
  }
  return e;
}

export function initInput() {
  const el = editor.canvas;
  el.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('dblclick', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !isTyping(e) && !spacePan) { spacePan = true; updateCursor(); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') { spacePan = false; updateCursor(); }
  });
}

export function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

function onDown(ev) {
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, type: ev.pointerType });
  if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
  if (ev.pointerType === 'touch' && pointers.size === 2) {
    // A second finger turns any tool action into a pinch and pan gesture.
    if (active && active.started) { active = null; history.revert(); }
    active = null;
    const [a, b] = [...pointers.values()];
    gesture = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    return;
  }
  if (pointers.size > 2 || gesture) return;
  try { editor.canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
  const pan = spacePan || ev.button === 1 || editor.toolName === 'hand';
  const now = performance.now();
  const isDouble = now - lastDown.time < 320 && Math.hypot(ev.clientX - lastDown.x, ev.clientY - lastDown.y) < 6;
  lastDown = { time: isDouble ? 0 : now, x: ev.clientX, y: ev.clientY };
  if (ev.button === 2) return;
  const rect = editor.canvas.getBoundingClientRect();
  const viewPoint = new paper.Point(ev.clientX - rect.left, ev.clientY - rect.top);
  const point = editor.view.viewToProject(viewPoint);
  active = { id: ev.pointerId, pan, downPoint: point, lastPoint: point, lastView: viewPoint, started: false };
  if (pan) { updateCursor('grabbing'); return; }
  const e = makeEvent(ev, 'down');
  e.isDouble = isDouble;
  const tool = editor.tools[editor.toolName];
  active.started = true;
  tool && tool.down && tool.down(e);
}

function onMove(ev) {
  if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, type: ev.pointerType });
  if (gesture && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const rect = editor.canvas.getBoundingClientRect();
    editor.panBy(mid.x - gesture.mid.x, mid.y - gesture.mid.y);
    if (gesture.dist > 0) editor.zoomBy(dist / gesture.dist, new paper.Point(mid.x - rect.left, mid.y - rect.top));
    gesture = { dist, mid };
    return;
  }
  const rect = editor.canvas.getBoundingClientRect();
  const inside = ev.clientX >= rect.left && ev.clientX <= rect.right && ev.clientY >= rect.top && ev.clientY <= rect.bottom;
  if (active && active.id === ev.pointerId) {
    const e = makeEvent(ev, 'drag');
    if (active.pan) {
      editor.panBy(e.viewDelta.x, e.viewDelta.y);
      active.lastView = e.viewPoint;
      active.lastPoint = editor.view.viewToProject(e.viewPoint);
      return;
    }
    const tool = editor.tools[editor.toolName];
    tool && tool.drag && tool.drag(e);
    active.lastPoint = e.point;
    active.lastView = e.viewPoint;
    renderRulers(e.point);
    editor.emit('cursor', e.point);
  } else if (!active && inside && (ev.pointerType === 'mouse' || ev.pointerType === 'pen')) {
    const e = makeEvent(ev, 'move');
    const tool = editor.tools[editor.toolName];
    tool && tool.move && tool.move(e);
    renderRulers(e.point);
    editor.emit('cursor', e.point);
  }
}

function onUp(ev) {
  pointers.delete(ev.pointerId);
  if (gesture) {
    if (pointers.size < 2) gesture = null;
    return;
  }
  if (!active || active.id !== ev.pointerId) return;
  const st = active;
  if (st.pan) { active = null; updateCursor(); return; }
  const e = makeEvent(ev, 'up');
  active = null;
  const tool = editor.tools[editor.toolName];
  tool && tool.up && tool.up(e);
}

function onWheel(ev) {
  ev.preventDefault();
  const rect = editor.canvas.getBoundingClientRect();
  const vp = new paper.Point(ev.clientX - rect.left, ev.clientY - rect.top);
  let dy = ev.deltaY, dx = ev.deltaX;
  if (ev.deltaMode === 1) { dy *= 16; dx *= 16; }
  if (ev.ctrlKey || ev.metaKey) {
    editor.zoomBy(Math.exp(-dy * 0.0025), vp);
  } else if (ev.shiftKey && !dx) {
    editor.panBy(-dy, 0);
  } else {
    editor.panBy(-dx, -dy);
  }
}
