import assert from 'node:assert/strict';
import { model, motion } from './helpers/knight-motion.mjs';
import test from 'node:test';
import { Quaternion, Vector3 } from '../src/view/three.js';

const nodes = new Map(model.nodes.map(node => [node.name, node]));
const unitScale = model.nodes[model.scenes[0].nodes[0]].scale[0];

function ballPosition(clip, side, frame) {
  const tracks = new Map(clip.tracks.map(track => [track.name, track.values]));
  const point = new Vector3().fromArray(tracks.get('Hips.position'), frame * 3);
  const rotation = new Quaternion().fromArray(tracks.get('Hips.quaternion'), frame * 4);
  for (const segment of ['UpLeg', 'Leg', 'Foot', 'ToeBase']) {
    const name = side + segment;
    point.add(new Vector3().fromArray(nodes.get(name).translation).applyQuaternion(rotation));
    rotation.multiply(new Quaternion().fromArray(tracks.get(name + '.quaternion'), frame * 4));
  }
  return point.multiplyScalar(unitScale);
}

test('V3 gameplay and preview keep planted and airborne forefeet on the original Mixamo trajectories', async () => {
  // Left and right ToeBase positions in metres, measured directly on the
  // source IP FBXs at their 30 Hz keys before gameplay timing is applied.
  const samples = [
    ['Idle', 'Idle1', 0, [0.19707, -0.01320, 0.40016], [-0.28873, -0.01322, -0.33868]],
    ['WalkForward', 'Walk_Fw_Loopable', 6, [0.11955, 0.01025, -0.02333], [-0.15400, 0.07625, -0.30822]],
    ['RunForward', 'Run_Fw_Loopable', 0, [0.25078, 0.26561, -0.77819], [-0.14799, 0.00196, 0.27274]],
    ['RunForward', 'Run_Fw_Loopable', 6, [0.16298, 0.06760, 0.16655], [-0.17524, 0.16972, -0.71781]],
  ];
  for (const [action, source, frame, left, right] of samples) {
    for (const clip of [motion.clip(action), await motion.loadClip(`IP/${source}`)]) {
      for (const [side, target] of [['Left', left], ['Right', right]]) {
        const actual = ballPosition(clip, side, frame);
        assert.ok(actual.distanceTo(new Vector3(...target)) < 0.001, `${clip.name}, ${side}, key ${frame}`);
      }
    }
  }
});
