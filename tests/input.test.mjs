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
  return { key, read: input.read };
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
