import assert from 'node:assert/strict';
import { motion, metadata } from './helpers/knight-motion.mjs';
import test from 'node:test';
import { readSwordV3, readSwordV3Preview } from '../src/view/sword-v3.js';

const walkSpeeds = { WalkForward: 'forwardGaitSpeed', WalkBackward: 'backwardGaitSpeed' };

function assertSeam(clip) {
  for (const track of clip.tracks) {
    const size = track.getValueSize();
    const first = track.values.slice(0, size);
    const last = track.values.slice(-size);
    // Opposite quaternion signs represent the same orientation.
    const sign = size === 4 && first.reduce((dot, v, i) => dot + v * last[i], 0) < 0 ? -1 : 1;
    assert.ok(first.every((v, i) => Math.abs(v - sign * last[i]) < 1e-6), `${clip.name} ${track.name}`);
  }
  const thigh = clip.tracks.find(track => track.name === 'LeftUpLeg.quaternion');
  for (const edge of [thigh.values.slice(0, 8), thigh.values.slice(-8)]) {
    assert.ok(edge.slice(0, 4).some((v, i) => Math.abs(v - edge[i + 4]) > 0.001),
      `${clip.name} must move into and out of the closing pose`);
  }
}

function assertStride(clip, speed) {
  // The original V3 forward and backward RM clips both travel 2.17473 metres.
  assert.ok(Math.abs(clip.duration * speed - 2.17473) < 0.0001, clip.name);
}

test('shipped gameplay and all sixteen directional walk previews close without a held frame', () => {
  for (const [name, setting] of Object.entries(walkSpeeds)) {
    const clip = motion.clip(name);
    const times = clip.tracks[0].times;
    // Source travel eases across the splice. Spend less than one 30 Hz tick
    // on each side, but keep enough swing time for a 60 Hz render.
    for (const step of [times[1], times.at(-1) - times.at(-2)]) {
      assert.ok(step > 1 / 60 && step < 1 / 30, name);
    }
    assertSeam(clip);
    assertStride(clip, motion.settings[setting]);
  }
  for (const mode of ['IP', 'RM']) {
    for (const direction of ['Fw', 'Bw', 'L', 'R', 'FL', 'FR', 'BL', 'BR']) {
      const id = `${mode}/Walk_${direction}_Loopable`;
      assertSeam(motion.clip(id));
    }
  }
});

function addLegacyPadding(clip) {
  for (const track of clip.tracks) {
    const size = track.type === 'vector' ? 3 : 4;
    if (track.name === 'Hips.position') track.values[track.values.length - 1] += 0.01;
    track.values.push(...track.values.slice(-size));
    track.times = Array.from({ length: track.values.length / size }, (_, i) => i / 30);
  }
  clip.duration = clip.tracks[0].times.at(-1);
}

test('the forward run uses the same closed V3 loop and stride in gameplay and preview', () => {
  const run = motion.clip('RunForward');
  assertSeam(run);
  assert.ok(Math.abs(run.duration * motion.settings.runGaitSpeed - 3.12425) < 0.0001);
  const id = 'IP/Run_Fw_Loopable';
  assert.equal(metadata.clips.find(clip => clip.name === id).gaitSpeed, motion.settings.runGaitSpeed);
  assert.deepEqual(motion.clip(id).tracks.map(t => [t.name, t.times, t.values]),
    run.tracks.map(t => [t.name, t.times, t.values]));
});

test('older local gameplay packs and preview files discard duplicate padding and retain stride distance', async () => {
  const states = ['WalkForward', 'WalkBackward', 'Attack', 'Combo', 'Finisher', 'Guard', 'RollBackward'];
  const times = Array.from({ length: 25 }, (_, i) => i / 30);
  const tracks = [
    { name: 'Hips.position', type: 'vector', times, values: times.flatMap(() => [0, 1, 0]) },
    { name: 'Hips.quaternion', type: 'quaternion', times, values: times.flatMap(() => [0, 0, 0, 1]) },
    { name: 'LeftUpLeg.quaternion', type: 'quaternion', times, values: times.flatMap((_, i) => {
      const angle = Math.sin(i * Math.PI / 12) * 0.2;
      return [Math.sin(angle), 0, 0, Math.cos(angle)];
    }) },
  ];
  const rig = { traverse: visit => ['Hips', 'LeftUpLeg'].forEach(name => visit({ name, isBone: true })) };
  const duration = times.at(-1);
  const gaitSpeed = 2.17473 / duration;
  const older = {
    format: 'endless-descent-sword-v3',
    settings: { comboJoinSeconds: 0.3, finisherJoinSeconds: 0.3, guardLoopStart: 0.2,
      forwardGaitSpeed: gaitSpeed, backwardGaitSpeed: gaitSpeed, rollCurve: [0, 1] },
    clips: states.map(name => ({ name, duration, tracks: structuredClone(tracks) })),
  };
  const jsonFile = value => new Blob([JSON.stringify(value)]);
  for (const [name, setting] of Object.entries(walkSpeeds)) {
    const clip = older.clips.find(clip => clip.name === name);
    const stride = clip.duration * older.settings[setting];
    addLegacyPadding(clip);
    older.settings[setting] = stride / clip.duration;
  }
  const gameplay = await readSwordV3(jsonFile(older), rig, states);
  for (const [name, setting] of Object.entries(walkSpeeds)) {
    const clip = gameplay.animations.find(clip => clip.name === name);
    assertSeam(clip);
    assertStride(clip, gameplay.settings[setting]);
  }
  const id = 'RM/Walk_Bw_Loopable';
  const source = { name: id, duration, tracks };
  addLegacyPadding(source);
  const clip = await readSwordV3Preview(jsonFile(source), rig, id);
  assert.ok(Math.abs(clip.duration - duration) < 1e-6);
  assertSeam(clip);
});
