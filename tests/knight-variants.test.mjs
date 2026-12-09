import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Matrix4, Quaternion, Vector3 } from '../src/view/three.js';
import { model as legacyModel, motion as legacyMotion, readKnightAsset } from './helpers/knight-motion.mjs';

const native = readKnightAsset('knight-v3.glb');

function restFingerprint({ nodes, skins }) {
  const joints = skins[0].joints;
  const parents = new Map(nodes.flatMap((n, i) => (n.children ?? []).map(child => [child, i])));
  const worlds = new Map();
  function world(i) {
    if (worlds.has(i)) return worlds.get(i);
    const node = nodes[i];
    const local = node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(
      new Vector3(...(node.translation ?? [0, 0, 0])),
      new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
      new Vector3(...(node.scale ?? [1, 1, 1])),
    );
    if (parents.has(i)) local.premultiply(world(parents.get(i)));
    worlds.set(i, local);
    return local;
  }
  // Names and the absolute joint frames are stable when geometry or node indices change.
  const records = joints.map(i => {
    const parent = parents.get(i);
    return [nodes[i].name, joints.includes(parent) ? nodes[parent].name : null,
      world(i).elements.map(v => Math.round(v * 1e6))];
  }).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return createHash('sha256').update(JSON.stringify(records)).digest('hex');
}

test('V3 exposes the canonical 65-joint rest skeleton with its own hierarchy and world bind frames', () => {
  assert.equal(native.model.skins[0].joints.length, 65);
  assert.equal(native.model.extras.v3Master.rest, '19ea2af00e5fb182c84f19664895e596dff59cabeb7caccc3bc9d103c4307f67');
  // Computed from the independently saved canonical V3 master, without mesh data.
  const canonical = '0a0a3fca2cf6ad5468c64152cf457906a8b42bed7b65da3913b8bd0a4f745884';
  assert.equal(restFingerprint(native.model), canonical);
  assert.notEqual(restFingerprint(legacyModel), canonical);
});

test('V3 game aliases and library actions carry the original local rotations', () => {
  // Reference samples from the independent direct-FBX export, XYZW in the canonical joint frame.
  // Game Guard begins with Defense_Start, Attack with Attack1_Stage1. Keys are frame indices.
  const samples = [
    ['Idle', 7, 'LeftLeg', [-.5133684, -.0003308, -.0094383, .8581164]],
    ['WalkForward', 10, 'LeftLeg', [-.5301480, -.0009033, -.0063939, .8478805]],
    ['RunForward', 9, 'RightUpLeg', [.0241721, .1550027, .9808143, .1157297]],
    ['Guard', 3, 'RightArm', [-.5152400, .0271258, .3595315, -.7775147]],
    ['Attack', 9, 'LeftUpLeg', [.1065841, .3319118, .9288893, -.1250566]],
    ['IP/Attack9_Stage1', 6, 'RightHand', [.1305391, .9644101, .0774153, .2165171]],
    ['RM/JumpAttack', 11, 'RightLeg', [-.7153743, -.0011930, .0048310, .6987237]],
  ];
  const read = (bank, clip, bone, frame) => {
    const track = bank.clip(clip).tracks.find(t => t.name === bone + '.quaternion');
    return new Quaternion().fromArray(track.values, frame * 4).normalize();
  };
  for (const [clip, frame, bone, components] of samples) {
    const reference = new Quaternion(...components).normalize();
    const actual = read(native.motion, clip, bone, frame);
    assert.ok(actual.angleTo(reference) < .00001, clip + ' ' + bone);
  }
  // Both assets use the same action names; a legacy calf pose must not be substituted.
  for (const [clip, frame, bone] of samples.filter(row => row[2].endsWith('Leg'))) {
    assert.ok(read(legacyMotion, clip, bone, frame).angleTo(read(native.motion, clip, bone, frame)) > .01, clip);
  }
});
