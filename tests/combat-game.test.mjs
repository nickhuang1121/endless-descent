import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/game/game.js';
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

test('opposite inputs chain from recovery in either direction without entering Idle', () => {
  for (const [first, second, firstAction, secondAction, family, activeEnd] of [
    ['left', 'right', 'LeftCut', 'RightCut', 9, 0.55],
    ['right', 'left', 'RightCut', 'LeftCut', 5, 0.52],
  ]) {
    const game = setup();
    const join = motion.clipDurations[`IP/Attack${family}_Stage1`];
    game.update({ technique: first }, activeEnd - 0.03);
    const serial = game.action.serial;
    game.update({ technique: second }, 0.04);
    assert.equal(game.action.name, firstAction);
    assert.doesNotMatch(game.combatStatus().cue, /^已接/);

    game.update({ technique: second }, 0.01);
    assert.match(game.combatStatus().cue, /^已接/);
    game.update(neutral, join - game.action.time + 0.01);
    assert.equal(game.action.name, secondAction);
    assert.equal(game.action.serial, serial + 1);
    near(game.action.time, 0.01);

    game.update(neutral, 0.78);
    assert.match(game.action.clip, /_Stage1_Back$/);
    assert.equal(game.combatStatus().phase, '收招');
    game.update({ technique: first }, 0.01);
    assert.equal(game.action.name, firstAction);
    assert.equal(game.action.serial, serial + 2);
    near(game.action.time, 0.01);
  }
});
