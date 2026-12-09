import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/game/game.js';
import { createRemnantEncounter } from '../src/game/remnant-encounter.js';
import { pathFrame } from '../src/game/path.js';
import { motion } from './helpers/knight-motion.mjs';

const settings = { ...motion.settings, clipDurations: motion.clipDurations };
function bladeAt(u, offset = 0) {
  const frame = pathFrame(u, {});
  return [-0.6, 0.6].map(x => ({ x: frame.x + offset, y: frame.y + 1.2, z: frame.z + x }));
}

test('the remnant blocks forward movement and releases the hallway on defeat', () => {
  const enemy = createRemnantEncounter(settings);
  const game = createGame();
  game.setMotionSettings(settings);
  game.player.u = 14;
  for (let i = 0; i < 120; i++) game.update({ axis: 1 }, 1 / 60, enemy.playerLimit(game.player));
  assert.ok(Math.abs(enemy.state.u - game.player.u - 0.78) < 1e-6);
  for (let serial = 0; serial < 3; serial++) {
    const swing = { serial };
    assert.equal(enemy.resolve(game.player, swing, bladeAt(enemy.state.u), null), 'hit');
    assert.equal(enemy.resolve(game.player, swing, bladeAt(enemy.state.u), null), false);
  }
  assert.equal(enemy.state.hp, 0);
  assert.equal(enemy.playerLimit(game.player), Infinity);
  for (let i = 0; i < 60; i++) game.update({ axis: 1 }, 1 / 60, enemy.playerLimit(game.player));
  assert.ok(game.player.u > enemy.state.u);
});

test('the remnant starts a native attack in range, and guard spends its hit without damage', () => {
  const enemy = createRemnantEncounter(settings);
  const player = { u: enemy.state.u - 1.18, floor: 1 };
  enemy.advance(player, 1 / 60);
  assert.equal(enemy.state.action, 'Attack');
  assert.equal(enemy.state.active, false);
  for (let i = 0; i < 20; i++) enemy.advance(player, 1 / 60);
  assert.equal(enemy.state.active, true);
  enemy.resolve(player, { serial: 0, name: 'Idle' }, null, bladeAt(player.u, 2));
  assert.equal(enemy.state.playerHp, 4);
  enemy.resolve(player, { serial: 1, name: 'Guard' }, null, bladeAt(player.u));
  assert.match(enemy.state.status, /擋下/);
  enemy.resolve(player, { serial: 2, name: 'Idle' }, null, bladeAt(player.u));
  assert.equal(enemy.state.playerHp, 4);
});
