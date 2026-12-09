import test from 'node:test';
import assert from 'node:assert/strict';
import { createPracticeModel } from '../src/game/practice.js';
import { PATH } from '../src/game/path.js';

const player = { u: 34, floor: 1 };
const action = { name: 'Attack', serial: 1, time: 0.4 };
const idle = { name: 'Idle', time: 0 };
function segment(pad, side = 0) {
  return {
    active: true,
    base: { x: pad.x - 0.5, y: pad.y, z: pad.z + side },
    tip: { x: pad.x + 0.5, y: pad.y, z: pad.z + side },
  };
}

test('a swept blade can cross a pad between frames, once per active swing', () => {
  const drill = createPracticeModel();
  drill.place(player);
  const pad = drill.state.pads[1];
  assert.equal(drill.update(player, action, 0.03, segment(pad, -0.44)).hit, false);
  assert.equal(drill.update(player, action, 0.03, segment(pad, 0.44)).hit, true);
  assert.equal(drill.update(player, action, 0.03, segment(pad)).hit, false);
  assert.equal(drill.update(player, { ...action, serial: 2 }, 0.03, segment(pad)).hit, true);
  assert.equal(drill.update(player, { ...action, serial: 3 }, 0.03, { ...segment(pad), active: false }).hit, false);
});

test('a pause or change of swing discards the old blade edge', () => {
  const drill = createPracticeModel();
  drill.place(player);
  const pad = drill.state.pads[1];
  drill.update(player, action, 0.05, segment(pad, -0.42));
  drill.update(player, action, 0.05, { paused: true });
  assert.equal(drill.update(player, action, 0.05, segment(pad, 0.42)).hit, false);
  assert.equal(drill.update(player, { ...action, serial: 2 }, 0.05, segment(pad, -0.42)).hit, false);
});

test('practice pads stay in place across a floor wrap and stop evaluating outside their path range', () => {
  const drill = createPracticeModel();
  const end = { u: PATH.FLOOR_LEN + 5.9, floor: 4 };
  drill.place(end);
  const oldPad = { ...drill.state.pads[1] };
  const entry = { u: 6.1, floor: 5 };
  const pad = drill.update(entry, idle, 0.02, {}).pads[1];
  for (const axis of ['x', 'y', 'z']) assert.equal(pad[axis], oldPad[axis] - PATH.FLOOR_SHIFT[axis]);
  assert.equal(drill.update(entry, action, 0.02, segment(pad)).hit, true);
  const away = { u: 30, floor: 5 };
  const far = drill.update(away, { ...action, serial: 2 }, 0.02, segment(pad));
  assert.ok(!far.hit && !far.visible);
  drill.clear();
  assert.equal(drill.update(entry, action, 0.02, segment(pad)).enabled, false);
});

test('the warning pauses in preview and distinguishes a timed parry from a sustained guard', () => {
  const drill = createPracticeModel();
  for (const [name, parry, text] of [['Guard', false, '格擋成功'], ['Parry', true, '架開來擊'], ['Idle', false, '穿過防線']]) {
    drill.place(player);
    drill.update(player, idle, 2.4, {});
    const pulse = drill.state.pulse;
    assert.ok(pulse > 0);
    drill.update(player, idle, 1, { paused: true });
    assert.equal(drill.state.pulse, pulse);
    const result = drill.update(player, { name, time: 0.1 }, 0.61, { parry });
    assert.equal(result.parried, parry);
    assert.ok(result.feedback.includes(text));
    assert.equal(drill.update(player, idle, 0.01, {}).parried, false);
  }
});
