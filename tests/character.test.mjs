import assert from 'node:assert/strict';
import { loadRig } from './helpers/knight-motion.mjs';
import { Matrix4, Vector3 } from '../src/view/three.js';
import test from 'node:test';
import { ACTION } from '../src/action-config.js';
import { MOVEMENT } from '../src/config.js';
import { createGame } from '../src/game/game.js';
import { PATH, pathFrame } from '../src/game/path.js';
import { rollProgress } from '../src/game/roll.js';

const TIMING = {
  attackSeconds: 1.2, comboJoinSeconds: 0.7,
  comboSeconds: 1.45, finisherJoinSeconds: 1.35, finisherSeconds: 1.5,
  rollSeconds: 1.2, rollCurve: [0, 0.3, 0.8, 1],
};

function gameWithMotion() {
  const game = createGame();
  game.setMotionSettings(TIMING);
  return game;
}

const held = { axis: 0, guard: false, attack: false, roll: false };
const tap = { ...held, attack: true };
const roll = { ...held, roll: true };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} ≠ ${b}`);

test('each low boot tip follows the toe joint on its own side', async () => {
  const rig = await loadRig();
  const armor = rig.getObjectByName('TP_KnightArmor');
  const restToMetres = new Matrix4().fromArray(armor.userData.v3RestToMetres);
  const point = new Vector3();
  const left = [], right = [];
  armor.traverse(part => {
    if (!part.isSkinnedMesh) return;
    const { position, skinIndex, skinWeight } = part.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(restToMetres);
      if (point.y > 0.075) continue;
      const toe = point.x > 0 ? 'LeftToeBase' : 'RightToeBase';
      let weight = 0;
      for (let j = 0; j < skinIndex.itemSize; j++) {
        if (part.skeleton.bones[skinIndex.getComponent(i, j)].name === toe) {
          weight += skinWeight.getComponent(i, j);
        }
      }
      (point.x > 0 ? left : right).push({ z: point.z, weight });
    }
  });
  for (const boot of [left, right]) {
    const furthest = Math.max(...boot.map(vertex => vertex.z));
    const tip = boot.filter(vertex => vertex.z >= furthest - 0.02);
    assert.ok(tip.length > 0);
    assert.ok(tip.every(vertex => vertex.weight > 0.9), 'forward 2 cm of the boot');
  }
});

test('a single tap finishes recovery and a second tap branches without resetting the swing', () => {
  const game = gameWithMotion();
  game.update(tap, 0.05);
  game.update(held, 0.8);
  assert.equal(game.action.name, 'Attack');
  close(game.action.time, 0.85);
  // Late taps miss the combo window and cannot restart stage one mid-swing.
  game.update(tap, 0.05);
  game.update(held, TIMING.attackSeconds - 0.9);
  assert.equal(game.action.name, 'Idle');

  game.update(tap, 0.05);
  for (let i = 0; i < 12; i++) game.update(held, 0.05);
  close(game.action.time, 0.65);
  assert.equal(game.action.name, 'Attack');
  game.update(tap, 0.1);
  assert.equal(game.action.name, 'Combo');
  close(game.action.time, 0.75 - TIMING.comboJoinSeconds);
  game.update(held, TIMING.comboSeconds);
  assert.equal(game.action.name, 'Idle');
  close(game.player.u, MOVEMENT.start);
});

test('each follow-up needs a tap near the current strike’s join point', () => {
  const game = gameWithMotion();
  game.update(tap, TIMING.comboJoinSeconds - 0.1);
  game.update(tap, 0.02);
  game.update(tap, 0.1);
  assert.equal(game.action.name, 'Combo');
  close(game.action.time, 0.02);

  game.update(tap, TIMING.finisherJoinSeconds - 0.12);
  assert.equal(game.action.name, 'Combo');
  game.update(tap, 0.15);
  assert.equal(game.action.name, 'Finisher');
  close(game.action.time, 0.05);
  game.update(tap, TIMING.finisherSeconds - 0.1);
  assert.equal(game.action.name, 'Finisher');
  game.update(held, 0.06);
  assert.equal(game.action.name, 'Idle');
});

test('early taps expire and each strike closes its own combo window', () => {
  const game = gameWithMotion();
  game.update(tap, 0.05);
  game.update(tap, TIMING.attackSeconds);
  assert.equal(game.action.name, 'Idle');

  game.update(tap, TIMING.comboJoinSeconds + 0.05);
  game.update(tap, 0.05);
  assert.equal(game.action.name, 'Combo');
  close(game.action.time, 0.05);
  game.update(tap, TIMING.comboSeconds);
  assert.equal(game.action.name, 'Idle');
});

test('a loaded motion profile sets combo timing, roll timing and roll progress', () => {
  const game = gameWithMotion();
  const profile = {
    attackSeconds: 0.9, comboJoinSeconds: 0.45,
    comboSeconds: 1.1, finisherJoinSeconds: 0.6,
    finisherSeconds: 0.8, rollSeconds: 0.75, rollCurve: [0, 0.8, 1],
  };
  game.setMotionSettings(profile);
  game.update(tap, 0.4);
  assert.equal(game.nextStrike, 2);
  game.update(tap, 0.08);
  assert.equal(game.action.name, 'Combo');
  close(game.action.time, 0.03);
  game.update(held, 0.52);
  assert.equal(game.nextStrike, 3);
  game.update(tap, 0.08);
  assert.equal(game.action.name, 'Finisher');
  game.update(held, 0.8);
  assert.equal(game.action.name, 'Idle');

  game.player.u = 20;
  game.update(roll, profile.rollSeconds / 2);
  close(game.player.u, 20 - ACTION.rollDistance * 0.8);
  game.update(held, profile.rollSeconds / 2);
  assert.equal(game.action.name, 'Idle');
  close(game.player.u, 20 - ACTION.rollDistance);
});

test('guard holds through a tap, releases into walking and is resumed after a roll', () => {
  const game = gameWithMotion();
  const guard = { ...held, axis: 1, guard: true };
  game.update(guard, 0.5);
  game.update({ ...guard, attack: true }, 1);
  assert.equal(game.action.name, 'Guard');
  close(game.player.u, MOVEMENT.start);
  game.update(1, 0.05);
  assert.equal(game.action.name, 'WalkForward');
  game.update({ ...guard, attack: true, roll: true }, 0.1);
  assert.equal(game.action.name, 'RollBackward');
  game.update(guard, TIMING.rollSeconds);
  assert.equal(game.action.name, 'Guard');
  assert.equal(game.player.speed, 0);
});

test('a roll follows the source curve independently of frame size and cannot cross the floor entrance', () => {
  const game = gameWithMotion();
  game.player.u = 20;
  game.update(roll, 0.4);
  close(rollProgress(0.4, TIMING.rollCurve, TIMING.rollSeconds), 0.3);
  close(game.player.u, 20 - ACTION.rollDistance * 0.3);
  let previous = game.player.u;
  for (let i = 0; i < 17; i++) {
    game.update(held, 0.05);
    assert.ok(game.player.u <= previous);
    previous = game.player.u;
  }
  close(game.player.u, 20 - ACTION.rollDistance);
  assert.equal(game.action.name, 'Idle');
  game.player.floor = 2;
  game.player.u = 3.2;
  game.update(roll, TIMING.rollSeconds);
  close(game.player.u, MOVEMENT.min);
  assert.equal(game.player.floor, 2);
});

test('backwards steps and rolls preserve the positive route tangent around a corner and at a floor wrap', () => {
  const game = gameWithMotion();
  game.player.u = PATH.pieces[1].v0 + 5;
  const start = pathFrame(game.player.u, {});
  game.update(-1, 0.1);
  assert.equal(game.action.name, 'WalkBackward');
  const step = pathFrame(game.player.u, {});
  assert.ok((step.x - start.x) * step.tx + (step.z - start.z) * step.tz < 0);
  game.update(roll, TIMING.rollSeconds);
  const finish = pathFrame(game.player.u, {});
  assert.ok(start.tx * finish.tx + start.tz * finish.tz > 0);
  const exit = pathFrame(PATH.FLOOR_LEN + 6.2, {});
  const entry = pathFrame(6.2, {});
  for (const key of ['tx', 'tz', 'rx', 'rz']) close(exit[key], entry[key]);
});
