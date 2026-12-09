import test from 'node:test';
import assert from 'node:assert/strict';
import { createInput } from '../src/input.js';

function desktop(t) {
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const layer = new EventTarget();
  const input = createInput({ layer });
  function key(type, timeStamp, code = 'KeyW', repeat = false) {
    const event = Object.assign(new Event(type, { cancelable: true }), { code, repeat });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    window.dispatchEvent(event);
  }
  const captures = new Set();
  layer.setPointerCapture = id => captures.add(id);
  layer.hasPointerCapture = id => captures.has(id);
  function mouse(type, button, buttons) {
    layer.dispatchEvent(Object.assign(new Event(type, { cancelable: true }),
      { pointerType: 'mouse', pointerId: 1, button, buttons }));
  }
  return { key, mouse, read: input.read };
}

test('double W runs only while the second press is held and key repeat does not arm it', t => {
  const { key, read } = desktop(t);
  key('keydown', 0);
  key('keydown', 100, 'KeyW', true);
  assert.equal(read().runAmount, 0);
  key('keyup', 150);
  key('keydown', 280);
  assert.equal(read().runAmount, 1);
  key('keydown', 600, 'KeyW', true);
  assert.equal(read().runAmount, 1);
  key('keyup', 610);
  assert.equal(read().axis, 0);
  assert.equal(read().runAmount, 0);
  key('keydown', 700);
  key('keyup', 740);
  key('keydown', 981);
  assert.equal(read().runAmount, 0);
});

test('a conflicting direction, lost focus or text entry cancels keyboard run input', t => {
  const { key, read } = desktop(t);
  key('keydown', 0);
  key('keyup', 20);
  key('keydown', 40);
  key('keydown', 50, 'KeyS');
  assert.equal(read().axis, 0);
  key('keyup', 60, 'KeyS');
  assert.equal(read().runAmount, 0);
  key('keyup', 70);
  key('keydown', 80);
  window.dispatchEvent(new Event('blur'));
  key('keydown', 90, 'KeyW', true);
  assert.equal(read().axis, 0);
  key('keyup', 100);
  key('keydown', 110);
  assert.equal(read().runAmount, 0);
  key('keyup', 120);
  window.closest = () => true;
  window.dispatchEvent(new Event('focusin'));
  key('keydown', 130);
  assert.equal(read().axis, 0);
  delete window.closest;
  key('keyup', 140);
  key('keydown', 150);
  assert.equal(read().runAmount, 0);
  key('keyup', 160);
  key('keydown', 170, 'ArrowUp');
  key('keyup', 180, 'ArrowUp');
  key('keydown', 190, 'ArrowUp');
  assert.equal(read().axis, 1);
  assert.equal(read().runAmount, 0);
});

test('keyboard techniques emit once and ignore repeat, text entry, and loss of focus', t => {
  const { key, read } = desktop(t);
  for (const [code, technique] of [['KeyA', 'left'], ['KeyD', 'right'], ['KeyF', 'parry'], ['KeyE', 'jump']]) {
    key('keydown', 0, code);
    assert.equal(read().technique, technique);
    key('keydown', 110, code, true);
    assert.equal(read().technique, undefined);
    key('keyup', 120, code);
  }
  key('keydown', 180, 'KeyE');
  window.dispatchEvent(new Event('blur'));
  assert.equal(read().technique, undefined);
  window.closest = () => true;
  key('keydown', 300, 'KeyA');
  assert.equal(read().technique, undefined);
});

test('pressing attack while holding the mouse guard emits only a counter, including chording', t => {
  const { mouse, read } = desktop(t);
  mouse('pointerdown', 2, 2);
  assert.equal(read().guard, true);
  mouse('pointermove', 0, 3);
  const counter = read();
  assert.equal(counter.guard, true);
  assert.equal(counter.technique, 'parry');
  assert.equal(counter.attack, false);
  mouse('pointermove', -1, 3);
  assert.equal(read().technique, undefined);
  mouse('pointerup', 2, 0);
  assert.equal(read().guard, false);
  mouse('pointerdown', 0, 1);
  assert.equal(read().attack, true);
});
