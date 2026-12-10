import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/game/game.js';
import { createRemnantEncounter, REMNANT_REACTIONS, remnantFrame, remnantRoster } from '../src/game/remnant-encounter.js';
import { pathFrame } from '../src/game/path.js';
import { motion } from './helpers/knight-motion.mjs';

const settings = { ...motion.settings, clipDurations: motion.clipDurations };
const reactions = Object.fromEntries(Object.entries(REMNANT_REACTIONS).map(([action, name]) =>
  [action, motion.clipDurations[name]]));

function bladeAt(frame, offset = 0) {
  return [-0.6, 0.6].map(x => ({ x: frame.x + offset, y: frame.y + 1.2, z: frame.z + x }));
}

test('hits interrupt a swing, and a defeated remnant falls before disappearing', () => {
  const encounter = createRemnantEncounter(settings, reactions);
  const [enemy, next] = encounter.state.enemies;
  const game = createGame();
  game.setMotionSettings(settings);
  game.player.u = 14;
  for (let i = 0; i < 120; i++) game.update({ axis: 1 }, 1 / 60, encounter.playerLimit(game.player));
  assert.ok(Math.abs(enemy.u - game.player.u - 0.78) < 1e-6);
  encounter.advance(game.player, 1 / 60);
  assert.equal(enemy.action, 'Attack');

  for (let serial = 0; serial < 3; serial++) {
    const swing = { serial };
    assert.equal(encounter.resolvePlayerHit(game.player, swing, bladeAt(remnantFrame(enemy, {}))), true);
    assert.equal(enemy.active, false);
    assert.equal(enemy.action, serial < 2 ? 'Hit' : 'Death');
    assert.equal(encounter.resolvePlayerHit(game.player, swing, bladeAt(remnantFrame(enemy, {}))), false);
    if (enemy.hp) encounter.advance(game.player, reactions.Hit + 0.01);
  }
  assert.equal(enemy.hp, 0);
  assert.ok(encounter.playerLimit(game.player) > enemy.u + 10);
  encounter.advance(game.player, reactions.Death);
  assert.equal(enemy.action, 'Death');
  encounter.advance(game.player, 0.36);
  assert.equal(enemy.action, 'Gone');
  assert.equal(next.hp, 3);
});

test('paired remnant attacks are staggered, retain their own hit limits and share player health', () => {
  const encounter = createRemnantEncounter(settings, reactions);
  const [, left, right] = encounter.state.enemies;
  const player = { u: left.u - 1.1, floor: 1 };
  encounter.advance(player, 1 / 60);
  assert.equal(left.action, 'Attack');
  for (let i = 0; i < 20; i++) encounter.advance(player, 1 / 60);
  assert.equal(left.active, true);
  assert.equal(right.active, false);
  const target = pathFrame(player.u, {});
  encounter.resolveEnemyHit(player, { serial: 0, name: 'Idle' }, [null, bladeAt(target, 2)]);
  assert.equal(encounter.state.playerHp, 6);
  encounter.resolveEnemyHit(player, { serial: 1, name: 'Guard' }, [null, bladeAt(target)]);
  assert.match(encounter.state.status, /擋下/);
  encounter.resolveEnemyHit(player, { serial: 2, name: 'Idle' }, [null, bladeAt(target)]);
  assert.equal(encounter.state.playerHp, 6);
});

test('a cleared floor stays clear and the next floor restores the fixed roster', () => {
  const encounter = createRemnantEncounter(settings, reactions);
  const player = { u: 15, floor: 1 };
  for (const enemy of encounter.state.enemies) Object.assign(enemy, { hp: 0, action: 'Gone' });
  encounter.advance(player, 30);
  assert.equal(encounter.playerLimit(player), Infinity);
  assert.ok(encounter.state.enemies.every(enemy => enemy.action === 'Gone'));
  player.floor = 2;
  player.u = 6;
  encounter.advance(player, 1 / 60);
  assert.equal(encounter.state.floor, 2);
  assert.equal(encounter.state.enemies.filter(enemy => enemy.hp > 0).length, remnantRoster);
  assert.ok(encounter.state.enemies.filter(enemy => enemy.side !== 0).length >= 2);
});

test('one swing records each enemy separately and a longer blade reaches farther', () => {
  const encounter = createRemnantEncounter(settings, reactions);
  const [, left, right] = encounter.state.enemies;
  const player = { u: left.u - 0.4, floor: 1 };
  encounter.advance(player, 1 / 60);
  const swing = { serial: 7 };
  assert.equal(encounter.resolvePlayerHit(player, swing, bladeAt(remnantFrame(left, {}))), true);
  assert.equal(left.hp, 2);
  assert.equal(right.hp, 3);
  assert.equal(encounter.resolvePlayerHit(player, swing, bladeAt(remnantFrame(right, {}))), true);
  assert.equal(right.hp, 2);
  assert.equal(encounter.resolvePlayerHit(player, swing, bladeAt(remnantFrame(right, {}))), false);

  const far = encounter.state.enemies[0];
  const approach = { u: far.u - 1.2, floor: 1 };
  encounter.advance(approach, 1 / 60);
  const frame = remnantFrame(far, {});
  const y = frame.y + 1.2;
  const miss = [{ x: frame.x, y, z: frame.z + 1.6 }, { x: frame.x, y, z: frame.z + 2.2 }];
  const reach = [{ x: frame.x, y, z: frame.z + 1.6 }, { x: frame.x, y, z: frame.z - 0.2 }];
  assert.equal(encounter.resolvePlayerHit(approach, { serial: 8 }, miss), false);
  assert.equal(encounter.resolvePlayerHit(approach, { serial: 9 }, reach), true);
});

test('distant remnants keep their health and skip the nearby combat cost', () => {
  const encounter = createRemnantEncounter(settings, reactions);
  const player = { u: 18, floor: 1 };
  const far = encounter.state.enemies[encounter.state.enemies.length - 1];
  const parked = far.u;
  encounter.advance(player, 1 / 60);
  assert.equal(far.awake, false);
  assert.ok(encounter.state.presence.active > 0);
  assert.ok(encounter.state.presence.active < remnantRoster);
  for (let i = 0; i < 90; i++) encounter.advance(player, 1 / 60);
  assert.equal(far.u, parked);
  assert.equal(far.hp, 3);
  assert.equal(far.awake, false);
  player.u = parked - 2;
  encounter.advance(player, 1 / 60);
  assert.equal(far.awake, true);
  assert.equal(far.hp, 3);

  const stations = {};
  for (const u of [18, 100, 180, 250, 330]) {
    player.u = u;
    encounter.advance(player, 1 / 60);
    stations[u] = encounter.state.presence.active;
    assert.ok(stations[u] < remnantRoster);
  }
  const elapsed = (run) => {
    const start = process.hrtime.bigint();
    run();
    return Number(process.hrtime.bigint() - start) / 1e6;
  };
  const quiet = createRemnantEncounter(settings, reactions);
  const walker = { u: 18, floor: 1 };
  quiet.advance(walker, 1 / 60);
  const culledActive = quiet.state.presence.active;
  const culledMs = elapsed(() => {
    for (let i = 0; i < 400; i++) quiet.advance(walker, 1 / 60);
  });
  const crowd = createRemnantEncounter(settings, reactions);
  for (const enemy of crowd.state.enemies) enemy.u = walker.u + 3;
  crowd.advance(walker, 1 / 60);
  const crowded = crowd.state.presence.active;
  const awakeMs = elapsed(() => {
    for (let i = 0; i < 400; i++) crowd.advance(walker, 1 / 60);
  });
  console.log(JSON.stringify({ roster: remnantRoster, stations, culledActive, culledMs: +culledMs.toFixed(2), crowded, awakeMs: +awakeMs.toFixed(2) }));
  assert.equal(crowded, remnantRoster);
  assert.ok(culledActive <= 8);
});

test('an unguarded hit triggers the V3 reaction and an ordinary block preserves the guard pose', () => {
  const encounter = createRemnantEncounter(settings, reactions);
  const [enemy] = encounter.state.enemies;
  const game = createGame();
  game.setMotionSettings(settings);
  game.player.u = enemy.u - 1.1;
  const target = bladeAt(pathFrame(game.player.u, {}));
  const struckBy = [];
  const impact = index => struckBy.push(index);

  enemy.awake = true;
  enemy.active = true;
  assert.equal(encounter.resolveEnemyHit(game.player, game.action, [target], impact), 'Hit');
  assert.equal(encounter.resolveEnemyHit(game.player, game.action, [target], impact), undefined);
  assert.equal(encounter.state.playerHp, 5);
  assert.equal(game.receiveImpact('Hit'), true);
  assert.equal(game.action.clip, 'RM/Hit_Bw');
  assert.equal(game.action.time, 0);
  game.update({ guard: true }, settings.clipDurations['RM/Hit_Bw']);
  assert.equal(game.action.name, 'Guard');

  enemy.hitPlayer = false;
  const before = { ...game.action };
  const result = encounter.resolveEnemyHit(game.player, game.action, [target], impact);
  assert.equal(result, 'Block');
  assert.equal(game.receiveImpact(result), false);
  assert.deepEqual(game.action, before);
  assert.equal(encounter.state.playerHp, 5);
  assert.deepEqual(struckBy, [0, 0]);
  game.update({ guard: true }, 1 / 60);
  assert.equal(game.action.name, 'Guard');
  assert.equal(game.action.serial, before.serial);
  assert.ok(game.action.time > before.time);
});
