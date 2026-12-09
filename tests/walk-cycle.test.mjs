import assert from 'node:assert/strict';
import { motion, metadata } from './helpers/knight-motion.mjs';
import test from 'node:test';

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

test('shipped gameplay and all sixteen directional walk previews close without a held frame', async () => {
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
      assertSeam(await motion.loadClip(id));
    }
  }
});

test('the forward run uses the same closed V3 loop and stride in gameplay and preview', async () => {
  const run = motion.clip('RunForward');
  assertSeam(run);
  assert.ok(Math.abs(run.duration * motion.settings.runGaitSpeed - 3.12425) < 0.0001);
  const id = 'IP/Run_Fw_Loopable';
  assert.equal(metadata.banks.flatMap(bank => bank.clips).find(clip => clip.name === id).gaitSpeed, motion.settings.runGaitSpeed);
  assert.deepEqual((await motion.loadClip(id)).tracks.map(t => [t.name, t.times, t.values]),
    run.tracks.map(t => [t.name, t.times, t.values]));
});
