import assert from 'node:assert/strict';
import { model, motion } from './helpers/knight-motion.mjs';
import test from 'node:test';
import * as THREE from '../src/view/three.js';
import { addPreviewSword } from '../src/view/preview-sword.js';
import { createSupportHand } from '../src/view/support-hand.js';

function loadRig() {
  function build(index) {
    const node = model.nodes[index];
    const bone = new THREE.Bone();
    bone.name = node.name;
    if (node.translation) bone.position.fromArray(node.translation);
    if (node.rotation) bone.quaternion.fromArray(node.rotation);
    if (node.scale) bone.scale.fromArray(node.scale);
    for (const child of node.children ?? []) bone.add(build(child));
    return bone;
  }
  return build(model.scenes[0].nodes[0]);
}

function sample(rig, name, frame) {
  for (const track of motion.clip(`IP/${name}`).tracks) {
    const [node, property] = track.name.split('.');
    const bone = rig.getObjectByName(node);
    if (bone) bone[property].fromArray(track.values, frame * (property === 'position' ? 3 : 4));
  }
}

function near(actual, expected, tolerance = 0.0001) {
  assert.ok(actual.distanceTo(expected) < tolerance, `${actual.toArray()} vs ${expected.toArray()}`);
}

test('the blade and guard follow the V3 weapon socket through poses and length changes', () => {
  const rig = loadRig();
  const hand = rig.getObjectByName('RightHand');
  const sword = addPreviewSword(hand);
  const guard = hand.getObjectByName('PreviewGuard');
  const blade = hand.getObjectByName('PreviewBlade');
  const tip = hand.getObjectByName('PreviewBladeTip');
  const local = (part, x, y) => hand.worldToLocal(part.localToWorld(new THREE.Vector3(x, y, 0)));
  const axis = new THREE.Vector3(0.946161, 0.142442, 0.290673);
  const across = new THREE.Vector3(0.200781, -0.962613, -0.181832);
  for (const pose of ['Idle1', 'Defense_Idle', 'Attack1_Stage1']) {
    sample(rig, pose, 8);
    for (const length of [60, 150]) {
      sword.setBladeLength(length);
      const base = new THREE.Vector3(), apex = new THREE.Vector3();
      sword.sampleBlade(base, apex);
      near(base, blade.localToWorld(new THREE.Vector3(0, -0.5, 0)));
      near(apex, tip.localToWorld(new THREE.Vector3(0, 0.5, 0)));
      const fromRoot = local(tip, 0, 0.5).sub(local(blade, 0, -0.5));
      assert.ok(Math.abs(fromRoot.length() - length) < 0.001);
      near(fromRoot.normalize(), axis);
      near(local(guard, 0.5, 0).sub(local(guard, -0.5, 0)).normalize(), across);
      near(local(guard, 0, 0), new THREE.Vector3(8.96133, 9.08294, 5.14662));
    }
  }
});

function leftPalm(rig) {
  const palm = new THREE.Vector3();
  for (const finger of ['Index', 'Middle', 'Ring']) {
    for (const [joint, weight] of [[1, 1], [2, 2], [3, 1]]) {
      const bone = rig.getObjectByName(`LeftHand${finger}${joint}`);
      palm.addScaledVector(bone.getWorldPosition(new THREE.Vector3()), weight / 12);
    }
  }
  return palm;
}

test('the support hand reaches a grip without twisting the wrist and releases to the sampled pose', () => {
  const rig = loadRig();
  sample(rig, 'Defense_Idle', 8);
  const right = rig.getObjectByName('RightHand');
  const wrist = rig.getObjectByName('LeftHand');
  const target = addPreviewSword(right).supportTarget(20, new THREE.Vector3());
  const worldTarget = right.localToWorld(target.clone());
  const original = leftPalm(rig);
  const orientation = () => wrist.getWorldQuaternion(new THREE.Quaternion()).normalize();
  const originalOrientation = orientation();
  const support = createSupportHand(rig);
  assert.ok(original.distanceTo(worldTarget) > 0.05);
  for (const weight of [0.5, 1, 0]) {
    support.apply(target, weight);
    near(leftPalm(rig), original.clone().lerp(worldTarget, weight));
    assert.ok(orientation().angleTo(originalOrientation) < 0.00001);
    support.reset();
    near(leftPalm(rig), original);
  }
});
