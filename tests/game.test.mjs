import assert from 'node:assert/strict';
import test from 'node:test';
import { MOVEMENT } from '../src/config.js';
import { createGame } from '../src/game/game.js';
import { frameAt, pathPoint, PATH } from '../src/game/path.js';

test('movement accelerates, reverses, and stops at the sealed entrance', () => {
  const { player, update } = createGame();
  assert.deepEqual(player, { u: 1.5, speed: 0, floor: 1, stride: 0 });

  update(1, 0.05);
  assert.equal(player.speed, MOVEMENT.forwardSpeed * MOVEMENT.stairFactor * (1 - Math.exp(-0.05 * 9)));
  assert.equal(player.u, 1.5 + player.speed * 0.05);

  for (let step = 0; step < 100; step++) update(-1, 0.05);
  assert.equal(player.u, 1.2);
  assert.ok(Math.abs(player.speed - (-MOVEMENT.backwardSpeed * MOVEMENT.stairFactor)) < 1e-12);
  for (let step = 0; step < 100; step++) update(0, 0.05);
  assert.equal(player.speed, 0);
  assert.equal(player.floor, 1);
});

test('exit stair keeps overshoot, speed, and stride when advancing floors', () => {
  const game = createGame();
  const { player } = game;
  const dt = 0.05;
  player.u = PATH.FLOOR_LEN + 5.95;
  player.speed = MOVEMENT.forwardSpeed * MOVEMENT.stairFactor;
  player.stride = 23;
  const travelled = player.speed * dt;
  const unwrapped = pathPoint(player.u + travelled, {});

  game.update(1, dt);
  const entry = pathPoint(player.u, {});
  assert.equal(player.floor, 2);
  assert.ok(Math.abs(player.u - (5.95 + travelled)) < 1e-12);
  assert.equal(player.speed, MOVEMENT.forwardSpeed * MOVEMENT.stairFactor);
  assert.ok(Math.abs(player.stride - (23 + travelled)) < 1e-12);
  for (const axis of ['x', 'y', 'z']) {
    assert.ok(Math.abs(unwrapped[axis] - entry[axis] - PATH.FLOOR_SHIFT[axis]) < 1e-12);
  }
  game.update(1, dt);
  assert.equal(player.floor, 2);
});

test('forward run input scales ground speed and returns to walking on the same contact', () => {
  const game = createGame();
  game.setMotionSettings({ runGaitSpeed: 6.2485 });
  game.player.u = 34;
  for (const [axis, runAmount, state, speed] of [
    [1, 0, 'WalkForward', MOVEMENT.forwardSpeed],
    [1, 0.5, 'RunForward', (MOVEMENT.forwardSpeed + MOVEMENT.runSpeed) / 2],
    [1, 1, 'RunForward', MOVEMENT.runSpeed],
    [0.8, 0, 'WalkForward', MOVEMENT.forwardSpeed * 0.8],
    [-1, 1, 'WalkBackward', -MOVEMENT.backwardSpeed],
  ]) {
    for (let frame = 0; frame < 90; frame++) game.update({ axis, runAmount }, 1 / 60);
    assert.equal(game.action.name, state);
    assert.ok(Math.abs(game.player.speed - speed) < 0.0001);
  }
});

test('releasing input blends out the walk while coasting and a light input resumes it', () => {
  for (const [axis, walk] of [[1, 'WalkForward'], [-1, 'WalkBackward']]) {
    const { player, action, update } = createGame();
    player.u = 34;
    for (let i = 0; i < 60; i++) update(axis, 1 / 60);
    assert.equal(action.name, walk);

    for (let i = 0; i < 60 && action.name === walk; i++) update(0, 1 / 60);
    assert.equal(action.name, 'Idle');
    assert.ok(Math.abs(player.speed) > 0.3 && Math.abs(player.speed) <= 0.4);
    const startOfCoast = player.u;
    for (let i = 0; i < 60; i++) update(0, 1 / 60);
    assert.ok((player.u - startOfCoast) * axis > 0);
    assert.equal(player.speed, 0);

    for (let i = 0; i < 30; i++) update({ axis: axis * 0.1 }, 1 / 60);
    assert.ok(Math.abs(player.speed) < 0.4);
    assert.equal(action.name, walk);
  }
});

test('the figure-eight path visits the crossing from different directions', () => {
  const first = frameAt(PATH.CROSS1, {});
  const second = frameAt(PATH.CROSS2, {});
  assert.ok(Math.hypot(first.x - second.x, first.z - second.z) < 1e-12);
  assert.ok(Math.abs(first.tx * second.tx + first.tz * second.tz) < 1e-12);
});
