import assert from 'node:assert/strict';
import test from 'node:test';
import { createHitStop } from '../src/view/hit-stop.js';
import { createMotionController } from '../src/view/character.js';
import { loadRig, motion } from './helpers/knight-motion.mjs';
import { Object3D, Quaternion } from '../src/view/three.js';

test('a hit holds the contact pose across two subsequent 30 FPS frames, then releases smoothly', () => {
  const hitStop = createHitStop();
  const frame = 1 / 30;
  assert.equal(hitStop.advance(1, frame), frame);
  assert.equal(hitStop.impact(1), true);
  for (let i = 0; i < 2; i++) {
    assert.equal(hitStop.advance(1, frame), 0);
    assert.equal(hitStop.impact(1), false);
  }
  assert.ok(hitStop.advance(1, frame) < frame / 2);
  assert.ok(Math.abs(hitStop.delay - 0.092) < 1e-8);
  for (let i = 0; i < 270; i++) {
    const dt = hitStop.advance(1, 0.001);
    assert.ok(dt > 0 && dt < 0.0016, 'follow-through must not snap');
  }
  assert.equal(hitStop.delay, 0);
  assert.equal(hitStop.impact(2), true);
  assert.equal(hitStop.advance(2, frame), 0);
  assert.equal(hitStop.advance(3, frame), frame);
  assert.equal(hitStop.delay, 0);
  hitStop.clear();
  assert.equal(hitStop.advance(2, frame), frame);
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
  for (let i = 0; i < 2; i++) {
    action.time += 1 / 30;
    controller.update(action, 0, 1 / 30, false);
    checkPose(0.34);
  }
  for (let i = 0; i < 17; i++) {
    action.time += 1 / 60;
    controller.update(action, 0, 1 / 60, false);
  }
  checkPose(action.time);
});
