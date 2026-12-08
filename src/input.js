// Movement input. The game only needs one number: axis in [-1, 1]
// (+1 = walk forward along the path, -1 = walk backwards). Turning is automatic.
//
//   phone portrait  : one thumb, stick appears where you press (lower part of the screen)
//   phone landscape : left thumb, stick appears on the left half
//   desktop         : W / S or arrow up / down (mouse drag also works)
//
// The rest of the screen is intentionally left free for the combat gestures
// (tap = attack, hold = guard, swipe down = roll) that come later.

import { INPUT } from './config.js';

const { radius: RADIUS, deadzone: DEADZONE, landscapeZone, portraitZone } = INPUT;

export function createInput({ layer, stick, knob }) {
  const keys = new Set();
  let pointerId = null;
  let originX = 0, originY = 0;
  let stickAxis = 0;

  const inZone = (x, y) => {
    const w = window.innerWidth, h = window.innerHeight;
    return w > h ? x < w * landscapeZone : y > h * portraitZone;
  };

  const release = () => {
    pointerId = null;
    stickAxis = 0;
    stick.classList.remove('active');
    stick.style.left = stick.style.top = '';
    knob.style.transform = '';
  };

  layer.addEventListener('pointerdown', (e) => {
    if (pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (!inZone(e.clientX, e.clientY)) return;
    pointerId = e.pointerId;
    originX = e.clientX; originY = e.clientY;
    layer.setPointerCapture(pointerId);
    stick.classList.add('active');
    stick.style.left = originX + 'px';
    stick.style.top = originY + 'px';
    e.preventDefault();
  });

  layer.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointerId) return;
    let dx = e.clientX - originX, dy = e.clientY - originY;
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) { dx *= RADIUS / len; dy *= RADIUS / len; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    // only the vertical part matters: up = forward, down = back
    const raw = -dy / RADIUS, mag = Math.abs(raw);
    stickAxis = mag < DEADZONE ? 0 : Math.sign(raw) * (mag - DEADZONE) / (1 - DEADZONE);
  });

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    layer.addEventListener(type, (e) => { if (e.pointerId === pointerId) release(); });
  }
  layer.addEventListener('contextmenu', (e) => e.preventDefault());

  const KEYMAP = { KeyW: 1, ArrowUp: 1, KeyS: -1, ArrowDown: -1 };
  window.addEventListener('keydown', (e) => {
    if (e.code in KEYMAP) { keys.add(e.code); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); release(); });

  return {
    /** -1 .. 1 */
    get axis() {
      let k = 0;
      for (const code of keys) k += KEYMAP[code];
      return k !== 0 ? Math.sign(k) : stickAxis;
    },
  };
}
