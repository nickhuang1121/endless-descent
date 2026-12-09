import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../src/view/three.js';
import { createMotionController } from '../src/view/character.js';
import { createBladeTrail } from '../src/view/blade-trail.js';

test('local preview of a gameplay clip never replaces its cached animation or clock', () => {
  const rig = new THREE.Group();
  const clip = (name, distance) => new THREE.AnimationClip(name, 1, [
    new THREE.VectorKeyframeTrack('.position', [0, 1], [0, 0, 0, distance, 0, 0]),
  ]);
  const id = 'RM/DashAttack';
  let loads = 0;
  const bundle = { clip(name) { assert.equal(name, id); loads++; return clip(id, 2); } };
  const motion = createMotionController(rig, [clip('Idle', 0)], {}, bundle);
  const attack = { name: 'Dash', clip: id, time: 0.8, clipTime: 0.5 };
  motion.update(attack, 0, 0.15, false);
  assert.equal(rig.position.x, 1);
  motion.setLibraryClip(clip(id, 6));
  motion.update({ name: id, time: 0.5 }, 0, 0.15, true);
  assert.equal(rig.position.x, 3);
  motion.setLibraryClip(clip('IP/Attack5', 0));
  motion.update(attack, 0, 0.15, false);
  assert.equal(rig.position.x, 1);
  assert.equal(loads, 1);
});

test('the sword trail stays within a single active swing and floor', () => {
  const scene = new THREE.Scene();
  const trail = createBladeTrail(scene);
  const mesh = scene.getObjectByName('SwordTrail');
  let x = 0, serial = 3, floor = 1;
  function tick(active = true, visible = true) {
    trail.update({ active, serial }, floor, 1 / 30, visible, (base, tip) => {
      base.set(x, 1, 0);
      tip.set(x, 2, 0);
    });
    x += 0.1;
  }
  tick();
  tick();
  assert.equal(mesh.visible, true);
  assert.equal(mesh.geometry.drawRange.count, 6);
  serial++;
  tick();
  assert.equal(mesh.visible, false);
  tick();
  floor++;
  tick();
  assert.equal(mesh.visible, false);
  tick();
  x += 10;
  tick();
  assert.equal(mesh.visible, false);
  tick();
  tick(true, false);
  assert.equal(mesh.visible, false);
});
