import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/game/game.js';
import { swordHandling } from '../src/game/sword-handling.js';
import { PATH } from '../src/game/path.js';
import { motion } from './helpers/knight-motion.mjs';

const neutral = { axis: 0 };
const tap = { attack: true };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' vs ' + b);
function setup() {
  const game = createGame();
  game.setMotionSettings({ ...motion.settings, clipDurations: motion.clipDurations });
  return game;
}

test('hit-stop lag keeps the visible swing inside the hit window', () => {
  const g = setup();
  g.update({ technique: 'left' }, 0.45);
  assert.equal(g.action.name, 'LeftCut');
  assert.equal(g.striking(0), true);
  g.update(neutral, 0.12);
  near(g.action.time, 0.57);
  assert.equal(g.striking(0), false);
  assert.equal(g.striking(0.08), true);
});

test('sword length slows a heavier blade and speeds a lighter one', () => {
  const heavy = swordHandling(150);
  const light = swordHandling(60);
  const base = swordHandling(105);
  assert.equal(base.weight, 1);
  assert.equal(base.attackRate, 1);
  assert.equal(base.moveRate, 1);
  assert.ok(heavy.weight > 1 && heavy.attackRate < 1 && heavy.moveRate < 1 && heavy.scale > 1);
  assert.ok(light.weight < 1 && light.attackRate > 1 && light.moveRate > 1 && light.scale < 1);
  const slow = setup();
  const fast = setup();
  slow.setSwordHandling(heavy);
  fast.setSwordHandling(light);
  slow.update({ technique: 'left' }, 0.2);
  fast.update({ technique: 'left' }, 0.2);
  assert.ok(fast.action.time > slow.action.time);
  const weighed = setup();
  const nimble = setup();
  weighed.setSwordHandling(heavy);
  nimble.setSwordHandling(light);
  for (let i = 0; i < 40; i++) {
    weighed.update({ axis: 1, runAmount: 1 }, 1 / 60);
    nimble.update({ axis: 1, runAmount: 1 }, 1 / 60);
  }
  assert.ok(nimble.player.speed > weighed.player.speed);
});

test('side cuts play the native connecting poses, branch once, and time out into their back clips', () => {
  for (const [side, first, second, family] of [
    ['left', 'LeftCut', 'LeftReturn', 9], ['right', 'RightCut', 'RightReturn', 5],
  ]) {
    const g = setup();
    const join = motion.clipDurations['IP/Attack' + family + '_Stage1'];
    g.update({ technique: side }, 0.45);
    assert.equal(g.action.name, first);
    assert.equal(g.action.active, true);
    g.update(tap, 0.01);
    g.update(neutral, join - 0.45);
    assert.equal(g.action.name, second);
    assert.equal(g.action.clip, 'IP/Attack' + family + '_Stage2');
    near(g.action.clipTime, 0.01);
    g.update(neutral, 2);
    g.update({ technique: side }, join + 0.03);
    assert.equal(g.action.clip, 'IP/Attack' + family + '_Stage1_Back');
    near(g.action.clipTime, 0.03);
    g.update(neutral, 2);
    assert.equal(g.action.name, 'Idle');
  }
});

test('basic strings can fork by direction, and commitment determines when held guard can interrupt', () => {
  const g = setup();
  g.update(tap, motion.settings.comboJoinSeconds - 0.08);
  g.update({ technique: 'right' }, 0.09);
  assert.equal(g.action.name, 'RightCut');
  g.update({ guard: true }, 0.55);
  assert.equal(g.action.name, 'RightCut');
  g.update({ guard: true }, 0.01);
  assert.equal(g.action.name, 'Guard');
  g.update({ technique: 'left' }, 0.55);
  g.update({ guard: true }, 0.15);
  assert.equal(g.action.name, 'LeftCut');
  g.update(neutral, 0.11);
  g.update({ guard: true }, 0.01);
  assert.equal(g.action.name, 'Guard');
});

test('dash preserves authored travel across a floor seam and sprint release grace expires', () => {
  const g = setup();
  g.player.u = PATH.FLOOR_LEN + 5.3;
  g.update({ axis: 1, runAmount: 1 }, 0.08);
  g.update(neutral, 0.19);
  const start = g.player.u;
  g.update(tap, 0.5);
  assert.equal(g.action.name, 'DashCut');
  near(g.player.u + PATH.FLOOR_LEN - start, 2.15);
  assert.equal(g.player.floor, 2);
  g.update(neutral, 1);
  g.update({ axis: 1, runAmount: 1 }, 0.1);
  g.update(neutral, 0.34);
  g.update(tap, 0.03);
  assert.equal(g.action.name, 'Attack');
});

test('roll only buffers a late follow-up, includes the full retreat and skips the second somersault', () => {
  const g = setup();
  const roll = motion.settings.rollSeconds;
  g.player.u = 34;
  g.update({ roll: true }, roll * 0.2);
  g.update(tap, roll * 0.5);
  assert.equal(g.combatStatus().cue, '輕點接起身掃斬');
  g.update(tap, roll * 0.3 + 0.005);
  assert.equal(g.action.name, 'RollCut');
  near(g.action.clipTime, 0.605);
  near(g.player.u, 34 - 4.67);
});

test('only a confirmed parry unlocks the short riposte, including the held mouse chord', () => {
  for (const input of [tap, { guard: true, technique: 'parry' }]) {
    const g = setup();
    g.update({ technique: 'parry' }, 0.1);
    g.confirmParry();
    assert.equal(g.action.name, 'Deflect');
    g.update(input, 0.1);
    assert.equal(g.action.name, 'Riposte');
    assert.equal(g.action.active, true);
    g.update(neutral, 1);
    g.update({ technique: 'parry' }, 0.1);
    g.update(tap, 0.25);
    assert.equal(g.action.name, 'Parry');
  }
});

test('early left-to-right uses the native return and right-to-left still starts at frame zero', () => {
  const game = setup();
  const join = motion.clipDurations['IP/Attack9_Stage1'];
  game.update({ technique: 'left' }, 0.51);
  const serial = game.action.serial;
  game.update({ technique: 'right' }, 0.05);
  assert.doesNotMatch(game.combatStatus().cue, /^已接/);

  game.update({ technique: 'right' }, 0.01);
  assert.match(game.combatStatus().cue, /^已接右斜斬/);
  game.update(neutral, join - game.action.time + 0.01);
  assert.equal(game.action.clip, 'IP/Attack9_Stage2');
  assert.equal(game.action.serial, serial + 1);
  near(game.action.clipTime, 0.01);
  game.update(neutral, 0.19);
  assert.equal(game.action.active, true);
  game.update(neutral, 0.16);
  game.update({ technique: 'left' }, 0.01);
  assert.equal(game.action.clip, 'IP/Attack9_Stage1');
  assert.equal(game.action.serial, serial + 2);
  near(game.action.clipTime, 0.01);

  const other = setup();
  other.update({ technique: 'right' }, 0.79);
  other.update({ technique: 'left' }, 0.01);
  assert.equal(other.action.clip, 'IP/Attack9_Stage1');
  near(other.action.clipTime, 0.01);
});

test('late left-to-right joins a later Attack5 frame with native hit and recovery timing', () => {
  const game = setup();
  const leftJoin = motion.clipDurations['IP/Attack9_Stage1'];
  const rightJoin = motion.clipDurations['IP/Attack5_Stage1'];
  game.update({ technique: 'left' }, leftJoin + 0.15);
  const serial = game.action.serial;
  game.update({ technique: 'right' }, 0.01);
  assert.equal(game.action.serial, serial);
  assert.equal(game.action.clip, 'IP/Attack9_Stage1_Back');
  game.update(neutral, leftJoin + 0.30 - game.action.time + 0.01);

  assert.equal(game.action.name, 'RightCut');
  assert.equal(game.action.serial, serial + 1);
  near(game.action.clipTime, 5 / 30 + 0.01);
  assert.equal(game.action.active, false);
  game.update(neutral, 0.37 - game.action.time);
  assert.equal(game.action.active, true);
  game.update(neutral, rightJoin - game.action.time + 0.01);
  assert.equal(game.action.clip, 'IP/Attack5_Stage1_Back');
  near(game.action.clipTime, 0.01);

  game.update(neutral, 1);
  game.update({ technique: 'right' }, 0.01);
  assert.equal(game.action.clip, 'IP/Attack5_Stage1');
  near(game.action.clipTime, 0.01);
});
