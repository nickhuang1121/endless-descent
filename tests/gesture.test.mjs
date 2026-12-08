import test from 'node:test';
import assert from 'node:assert/strict';
import { createGesture } from '../src/gesture.js';

const idle = { axis: 0, guard: false, attack: false, roll: false };
const begin = (g) => g.begin(1, 100, 100, 0);
const move = (g, dy, t) => g.move(1, 100, 100 + dy, t);
const end = (g, dy, t) => g.end(1, 100, 100 + dy, t);

test('tap emits once on release, and a stationary long hold guards until released', () => {
  const g = createGesture();
  begin(g);
  assert.deepEqual(g.read(30), idle);
  end(g, 1, 90);
  assert.deepEqual(g.read(90), { ...idle, attack: true });
  assert.deepEqual(g.read(91), idle);
  begin(g);
  assert.ok(g.read(301).guard);
  move(g, 80, 330);
  assert.deepEqual(g.read(340), { ...idle, guard: true });
  end(g, 80, 380);
  assert.deepEqual(g.read(390), idle);
});

test('slow down-drag locks movement even if the finger then accelerates', () => {
  const g = createGesture();
  begin(g);
  move(g, 20, 60);
  assert.ok(g.read(60).axis < 0);
  move(g, 82, 95);
  assert.deepEqual(g.read(100), { ...idle, axis: -1 });
  end(g, 82, 120);
  assert.deepEqual(g.read(121), idle);
});

test('a short brisk downward stroke resolves to a single roll, including on release', () => {
  for (const lifted of [false, true]) {
    const g = createGesture();
    begin(g);
    move(g, 22, 18);
    assert.deepEqual(g.read(19), idle);
    if (lifted) end(g, 75, 75);
    else move(g, 75, 75);
    assert.deepEqual(g.read(76), { ...idle, roll: true });
    end(g, 75, 100);
    assert.deepEqual(g.read(101), idle);
  }
});

test('waiting while displaced resolves a pending swipe into movement, never guard', () => {
  const g = createGesture();
  begin(g);
  move(g, 32, 20);
  assert.ok(g.read(300).axis < 0);
  move(g, 100, 310);
  assert.deepEqual(g.read(311), { ...idle, axis: -1 });
  g.drop(1);
  assert.deepEqual(g.read(320), idle);
});

test('upward drag advances, cancellation clears it, and secondary touches suppress taps', () => {
  const g = createGesture();
  begin(g);
  move(g, -100, 30);
  assert.deepEqual(g.read(100), { ...idle, axis: 1 });
  g.reset();
  assert.deepEqual(g.read(110), idle);
  begin(g);
  g.begin(2, 100, 120, 20);
  g.end(2, 100, 120, 60);
  end(g, 0, 70);
  assert.deepEqual(g.read(80), idle);
  begin(g);
  g.drop(1);
  end(g, 1, 80);
  assert.deepEqual(g.read(100), idle);
});

test('horizontal drag cannot turn into a tap by returning to its starting point', () => {
  const g = createGesture();
  begin(g);
  g.move(1, 135, 100, 42);
  end(g, 0, 123);
  assert.deepEqual(g.read(124), idle);
});
