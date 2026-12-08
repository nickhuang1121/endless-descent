import { INPUT } from './config.js';
import { createGesture } from './gesture.js';

const FORWARD = new Set(['KeyW', 'ArrowUp']);
const BACK = new Set(['KeyS', 'ArrowDown']);
const isMouse = (event) => event.pointerType === 'mouse';

function attachTouch(layer) {
  const gesture = createGesture();
  layer.addEventListener('pointerdown', (event) => {
    if (isMouse(event)) return;
    event.preventDefault();
    layer.setPointerCapture(event.pointerId);
    gesture.begin(event.pointerId, event.clientX, event.clientY, event.timeStamp);
  });
  layer.addEventListener('pointermove', (event) => {
    if (!isMouse(event)) gesture.move(event.pointerId, event.clientX, event.clientY, event.timeStamp);
  });
  layer.addEventListener('pointerup', (event) => {
    if (!isMouse(event)) gesture.end(event.pointerId, event.clientX, event.clientY, event.timeStamp);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    layer.addEventListener(type, (event) => gesture.drop(event.pointerId));
  }
  return gesture;
}

function attachDesktop(layer, toggleView) {
  const keys = new Set();
  let guard = false;
  let attack = false;
  let roll = false;

  function reset() {
    keys.clear();
    guard = attack = roll = false;
  }

  // Pointer Events report the middle of a multi-button chord as pointermove.
  function mouseButtons(event) {
    if (!isMouse(event)) return;
    if (event.button === 0 && (event.buttons & 1)) attack = true;
    guard = Boolean(event.buttons & 2);
  }
  layer.addEventListener('pointerdown', (event) => {
    if (!isMouse(event)) return;
    event.preventDefault();
    layer.setPointerCapture(event.pointerId);
    mouseButtons(event);
  });
  layer.addEventListener('pointermove', (event) => {
    if (layer.hasPointerCapture(event.pointerId)) mouseButtons(event);
  });
  layer.addEventListener('pointerup', mouseButtons);
  for (const type of ['pointercancel', 'lostpointercapture']) {
    layer.addEventListener(type, (event) => { if (isMouse(event)) guard = false; });
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (event.code === 'Space' && event.target.closest?.('button')) return;
    if (FORWARD.has(event.code) || BACK.has(event.code)) {
      keys.add(event.code);
    } else if (event.code === 'Space') {
      if (!event.repeat) roll = true;
    } else if (event.code === 'KeyV') {
      if (!event.repeat) toggleView();
    } else {
      return;
    }
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));

  return {
    reset,
    read() {
      const forward = keys.has('KeyW') || keys.has('ArrowUp');
      const back = keys.has('KeyS') || keys.has('ArrowDown');
      const command = { axis: Number(forward) - Number(back), guard, attack, roll };
      attack = roll = false;
      return command;
    },
  };
}

export function createInput({ layer, toggleView }) {
  const touch = attachTouch(layer);
  const desktop = attachDesktop(layer, toggleView);
  const button = document.getElementById('view-toggle');
  let touchPress;
  let handledTouch = false;
  button.addEventListener('pointerdown', (event) => {
    handledTouch = false;
    touchPress = event.pointerType === 'touch' && event.isPrimary ?
      { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  });
  button.addEventListener('pointercancel', () => { touchPress = null; });
  button.addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'touch') return;
    // Some mobile browsers suppress the compatibility click after a swipe.
    handledTouch = true;
    if (touchPress?.id === event.pointerId &&
        Math.hypot(event.clientX - touchPress.x, event.clientY - touchPress.y) <= INPUT.tapSlopPx) {
      toggleView();
      button.blur();
    }
    touchPress = null;
  });
  button.addEventListener('click', (event) => {
    if (handledTouch && event.detail > 0) return;
    toggleView();
    if (event.detail > 0) button.blur();
  });
  layer.addEventListener('contextmenu', (event) => event.preventDefault());
  const reset = () => { touch.reset(); desktop.reset(); };
  window.addEventListener('blur', reset);
  window.addEventListener('pagehide', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
  return {
    read() {
      const a = desktop.read();
      const b = touch.read(performance.now());
      return { axis: a.axis || b.axis, guard: a.guard || b.guard,
        attack: a.attack || b.attack, roll: a.roll || b.roll };
    },
  };
}
