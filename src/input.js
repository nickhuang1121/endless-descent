import { INPUT } from './config.js?v=combat';
import { createGesture } from './gesture.js?v=combat';

const FORWARD = new Set(['KeyW', 'ArrowUp']);
const BACK = new Set(['KeyS', 'ArrowDown']);
const TECHNIQUES = new Map([['KeyA', 'left'], ['KeyD', 'right'], ['KeyE', 'jump'], ['KeyF', 'parry']]);
const isMouse = (event) => event.pointerType === 'mouse';
const isEditing = target => target.closest?.('input, textarea, select, [contenteditable="true"]');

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

function attachDesktop(layer) {
  const keys = new Set();
  let guard = false;
  let technique;
  let attack = false;
  let roll = false;
  let lastWDown = -Infinity;
  let running = false;

  function reset() {
    keys.clear();
    technique = undefined;
    guard = attack = roll = false;
    lastWDown = -Infinity;
    running = false;
  }

  // Pointer Events report the middle of a multi-button chord as pointermove.
  function mouseButtons(event) {
    if (!isMouse(event)) return;
    guard = Boolean(event.buttons & 2);
    if (event.button === 0 && (event.buttons & 1)) {
      if (guard) technique = 'parry';
      else attack = true;
    }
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
    if (isEditing(event.target)) return;
    if (event.code === 'Space' && event.target.closest?.('button')) return;
    if (FORWARD.has(event.code) || BACK.has(event.code)) {
      if (!event.repeat && !keys.has(event.code)) {
        keys.add(event.code);
        if (event.code === 'KeyW' && !keys.has('KeyS') && !keys.has('ArrowDown')) {
          running = event.timeStamp - lastWDown <= INPUT.runDoubleTapMs;
          lastWDown = running ? -Infinity : event.timeStamp;
        } else {
          lastWDown = -Infinity;
          if (BACK.has(event.code)) running = false;
        }
      }
    } else if (TECHNIQUES.has(event.code)) {
      if (!event.repeat) technique = TECHNIQUES.get(event.code);
    } else if (event.code === 'Space') {
      if (!event.repeat) roll = true;
    } else {
      return;
    }
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    keys.delete(event.code);
    if (event.code === 'KeyW') running = false;
  });
  window.addEventListener('focusin', (event) => { if (isEditing(event.target)) reset(); });

  return {
    reset,
    read() {
      const forward = keys.has('KeyW') || keys.has('ArrowUp');
      const back = keys.has('KeyS') || keys.has('ArrowDown');
      const command = { axis: Number(forward) - Number(back), runAmount: Number(running), guard, attack, roll };
      if (technique) command.technique = technique;
      attack = roll = false;
      technique = undefined;
      return command;
    },
  };
}

export function createInput({ layer }) {
  const touch = attachTouch(layer);
  const desktop = attachDesktop(layer);
  layer.addEventListener('contextmenu', (event) => event.preventDefault());
  const reset = () => { touch.reset(); desktop.reset(); };
  window.addEventListener('blur', reset);
  window.addEventListener('pagehide', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
  return {
    read() {
      const a = desktop.read();
      const b = touch.read(performance.now());
      const movement = a.axis ? a : b;
      const command = { axis: movement.axis, runAmount: movement.runAmount, guard: a.guard || b.guard,
        attack: a.attack || b.attack, roll: a.roll || b.roll };
      const technique = a.technique ?? b.technique;
      if (technique) command.technique = technique;
      return command;
    },
  };
}
