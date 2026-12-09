import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { assertV3Skeleton } from '../src/view/character.js';
import { Matrix4, Quaternion, Vector3 } from '../src/view/three.js';
import { loadRig, model, motion, playDir, readSkin } from './helpers/knight-motion.mjs';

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
  const byName = ([a], [b]) => a < b ? -1 : a > b ? 1 : 0;
  const records = joints.map(i => {
    const parent = parents.get(i);
    return [nodes[i].name, joints.includes(parent) ? nodes[parent].name : null,
      world(i).elements.map(v => Math.round(v * 1e6))];
  }).sort(byName);
  const local = joints.map(i => {
    const node = nodes[i];
    return [node.name, nodes[parents.get(i)]?.name ?? null, node.translation ?? [0, 0, 0],
      node.rotation ?? [0, 0, 0, 1], node.scale ?? [1, 1, 1], node.matrix ?? null];
  }).sort(byName);
  const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return { world: digest(records), local: digest(local) };
}

test('V3 exposes the canonical 65-joint rest skeleton with its own hierarchy and world bind frames', () => {
  const { model: source } = readSkin(new URL('../knight-v3.glb', playDir));
  assert.equal(source.extras.knightMotion, undefined);
  assert.ok(!source.animations?.length);
  for (const skin of [source, model]) {
    assert.equal(skin.skins[0].joints.length, 65);
    assert.equal(skin.extras.v3Master.rest, '19ea2af00e5fb182c84f19664895e596dff59cabeb7caccc3bc9d103c4307f67');
    // Computed from the independently saved canonical V3 master, without mesh data.
    assert.deepEqual(restFingerprint(skin), {
      world: '0a0a3fca2cf6ad5468c64152cf457906a8b42bed7b65da3913b8bd0a4f745884',
      local: 'b13526c36e17fe301865be1866f5ee68c7f9bbf26e33f475b19bf05c1de50ec8',
    });
  }
});

test('skin compatibility checks the actual rest pose, unique joints and hierarchy', async () => {
  const rig = await loadRig();
  const validate = () => assertV3Skeleton(rig, model.extras.v3Master.rest, motion);
  validate();
  assert.throws(() => assertV3Skeleton(rig, 'incorrect', motion), /rest pose/);

  const knee = rig.getObjectByName('LeftLeg');
  const hip = knee.parent;
  const position = knee.position.clone();
  knee.position.x += 0.1;
  assert.throws(validate, /bind frame/);
  knee.position.copy(position);

  knee.name = 'RightLeg';
  assert.throws(validate, /Duplicate/);
  knee.name = 'LeftLeg';
  validate();

  // Object3D.attach preserves the knee's world transform. Its parent alone becomes incompatible.
  hip.parent.attach(knee);
  assert.throws(validate, /bind frame/);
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
    const actual = read(motion, clip, bone, frame);
    assert.ok(actual.angleTo(reference) < .00001, clip + ' ' + bone);
  }
});
