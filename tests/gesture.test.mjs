import test from 'node:test';
import assert from 'node:assert/strict';
import { createGesture } from '../src/gesture.js';

const idle = { axis: 0, runAmount: 0, guard: false, attack: false, roll: false };
const begin = (g) => g.begin(1, 100, 100, 0);
const move = (g, dy, t) => g.move(1, 100, 100 + dy, t);
const end = (g, dy, t) => g.end(1, 100, 100 + dy, t);

test('a release before the guard hold still attacks, and the hold itself is shorter than a slow press', () => {
  const early = createGesture();
  begin(early);
  assert.equal(early.read(179).guard, false);
  end(early, 0, 179);
  assert.deepEqual(early.read(179), { ...idle, attack: true });
  const held = createGesture();
  begin(held);
  assert.equal(held.read(180).guard, true);
  end(held, 0, 260);
  assert.deepEqual(held.read(260), idle);
});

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
  assert.deepEqual(g.read(100), { ...idle, axis: 1, runAmount: 1 });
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

test('one forward drag can walk, run past 60 percent, and return to walking', () => {
  const g = createGesture();
  g.begin(1, 0, 400, 0);
  for (const [travel, walk, run] of [
    [0.3, 0.5, 0], [0.6, 1, 0], [0.601, 1, 0.0025],
    [0.8, 1, 0.5], [1.1, 1, 1], [0.6, 1, 0], [0.3, 0.5, 0], [-0.5, -0.5, 0],
  ]) {
    g.move(1, 0, 400 - 68 * travel, 120);
    const cmd = g.read(120);
    assert.ok(Math.abs(cmd.axis - walk) < 1e-8);
    assert.ok(Math.abs(cmd.runAmount - run) < 1e-8);
    if (run === 0) assert.equal(cmd.runAmount, 0);
  }
  g.end(1, 0, 332, 400);
  assert.deepEqual(g.read(401), idle);
});

test('lateral strokes choose a single technique without claiming diagonal or vertical movement', () => {
  for (const [dx, technique] of [[-50, 'left'], [50, 'right']]) {
    const g = createGesture();
    begin(g);
    g.move(1, 100 + dx / 2, 108, 40);
    assert.deepEqual(g.read(40), idle);
    g.move(1, 100 + dx, 108, 80);
    assert.deepEqual(g.read(80), { ...idle, technique });
    g.move(1, 100 - dx, 40, 100);
    g.end(1, 100, 100, 110);
    assert.deepEqual(g.read(111), idle);
  }
  const g = createGesture();
  begin(g);
  g.move(1, 130, 130, 30);
  g.end(1, 165, 135, 60);
  assert.deepEqual(g.read(61), idle);
  begin(g);
  move(g, -30, 40);
  g.end(1, 170, 70, 80);
  assert.deepEqual(g.read(81), idle);
});

test('a held guard converts once on deliberate lateral or upward travel, even between frames', () => {
  for (const [x, y, technique] of [[30, 94, 'parry'], [165, 99, 'parry'], [103, 35, 'jump']]) {
    const g = createGesture();
    begin(g);
    g.move(1, x, y, 310);
    assert.deepEqual(g.read(311), { ...idle, guard: true, technique });
    g.move(1, 35, 100, 360);
    assert.deepEqual(g.read(361), { ...idle, guard: true });
    end(g, 0, 380);
    assert.deepEqual(g.read(381), idle);
    begin(g);
    g.end(1, x, y, 330);
    assert.deepEqual(g.read(331), { ...idle, technique });
  }
});

test('interrupted lateral and guard strokes cannot complete after cancellation', () => {
  const g = createGesture();
  begin(g);
  g.move(1, 125, 103, 50);
  g.begin(2, 20, 50, 60);
  g.end(1, 170, 100, 80);
  g.end(2, 90, 50, 90);
  assert.deepEqual(g.read(91), idle);
  begin(g);
  assert.equal(g.read(310).guard, true);
  g.drop(1);
  g.end(1, 160, 100, 400);
  assert.deepEqual(g.read(401), idle);
});

test('input event timestamps preserve taps and swipes queued behind a slow rendering frame', () => {
  const g = createGesture();
  begin(g);
  assert.equal(g.read(390).guard, true);
  g.end(1, 100, 100, 75);
  assert.deepEqual(g.read(405), { ...idle, attack: true });
  begin(g);
  assert.equal(g.read(390).guard, true);
  g.move(1, 45, 100, 65);
  g.end(1, 45, 100, 85);
  assert.deepEqual(g.read(406), { ...idle, technique: 'left' });
});
