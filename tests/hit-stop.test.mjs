import assert from 'node:assert/strict';
import test from 'node:test';
import { createHitStop } from '../src/view/hit-stop.js';
import { createMotionController } from '../src/view/character.js';
import { loadRig, motion } from './helpers/knight-motion.mjs';
import { Object3D, Quaternion } from '../src/view/three.js';

test('a hit adds up to 32 ms of pose lag then catches up smoothly without playing backward', () => {
  const hitStop = createHitStop();
  assert.equal(hitStop.sample(1, 0.3, 0.016), 0.3);
  assert.equal(hitStop.impact(1), true);
  assert.equal(hitStop.sample(1, 0.3, 0), 0.3);
  let previous = 0.3;
  for (let i = 1; i <= 240; i++) {
    const time = 0.3 + i / 1000;
    assert.equal(hitStop.impact(1), false);
    const pose = hitStop.sample(1, time, 0.001);
    assert.ok(pose >= previous && pose <= time);
    assert.ok(pose - previous < 0.0014, 'follow-through must not snap');
    if (i === 80) assert.ok(time - pose > 0.03 && time - pose < 0.032);
    previous = pose;
  }
  assert.equal(previous, 0.54);
  assert.equal(hitStop.impact(2), true);
  assert.equal(hitStop.sample(3, 0.02, 0.016), 0.02);
  hitStop.clear();
  assert.equal(hitStop.sample(2, 0.31, 0.016), 0.31);
});

test('the player mixer samples the same V3 swing pose at the slowed clock, then rejoins the original clip', async () => {
  const rig = await loadRig();
  const grip = new Object3D();
  grip.name = 'V3SupportGrip';
  rig.add(grip);
  const clip = motion.clip('Attack');
  const controller = createMotionController(rig, [clip], motion.settings, motion);
  const reference = clip.tracks.find(track => track.name === 'RightArm.quaternion').createInterpolant();
  const bone = rig.getObjectByName('RightArm');
  const checkPose = time => {
    const expected = new Quaternion().fromArray(reference.evaluate(time)).normalize();
    assert.ok(bone.quaternion.clone().normalize().angleTo(expected) < 0.001);
  };
  const action = { name: 'Attack', serial: 9, time: 0.34 };
  controller.update(action, 0, 1 / 60, false);
  checkPose(action.time);
  controller.impact(action.serial);
  action.time += 0.08;
  controller.update(action, 0, 0.08, false);
  checkPose(action.time - 0.0312);
  action.time += 0.16;
  controller.update(action, 0, 0.16, false);
  checkPose(action.time);
});
