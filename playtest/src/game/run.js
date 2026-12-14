import { createItems } from './items.js';
import { createUpgrades } from './upgrades.js';
import { UPGRADES } from './balance.js';
import { createRemnantEncounter } from './remnant-encounter.js?v=6243ed7de4';

// Enter near the foot of the stair. Subsequent floors retain the continuous stair seam.
const ENTRY = 15.5;
const validFloor = n => Number.isSafeInteger(n) && n >= 1 && n <= 1e7;
const sane = (n, cap) => Number.isFinite(n) ? Math.max(0, Math.min(n, cap)) : 0;
const ramp = x => Math.min(1, Math.max(0, x));

export function createRun({ game, settings, reactions, data = {}, save = () => {}, emit = () => {}, random = Math.random }) {
  const { player, action } = game;
  const items = createItems();
  const upgrades = createUpgrades(random);
  const seen = new Set(data.seen ?? []);
  const saved = data.run;
  const checkpoint = saved?.v === 1 && validFloor(saved.floor) && saved.hp > 0 && Number.isFinite(saved.hp)
    ? saved : null;
  let best = validFloor(data.best) ? data.best : 0;
  let prevBest = checkpoint ? Math.min(best, sane(checkpoint.prevBest ?? best, best)) : best;
  const stats = { kills: 0, seconds: 0, started: false, offers: [], dead: false, record: false, cruising: false };
  let dryKills = 0;
  let runUp = 0;
  if (checkpoint) {
    player.floor = checkpoint.floor;
    items.load(checkpoint.items);
    upgrades.load(checkpoint.upgrades);
    stats.seconds = sane(checkpoint.seconds, 1e10);
    stats.kills = Math.floor(sane(checkpoint.kills, 1e9));
    dryKills = Math.floor(sane(checkpoint.dryKills, 8));
    if (Array.isArray(checkpoint.offers)) {
      stats.offers = [...new Set(checkpoint.offers)].filter(id => typeof id === 'string' &&
        Object.hasOwn(UPGRADES, id) && upgrades.bonus(id) < UPGRADES[id].cap).slice(0, 3).map(upgrades.describe);
    }
  }
  player.u = player.floor === 1 ? ENTRY : 6;
  game.setPace(upgrades.pace());
  const encounter = createRemnantEncounter(settings, reactions, player.floor, {
    seed: Number.isInteger(checkpoint?.seed) ? checkpoint.seed : undefined,
    random, bonusHp: () => upgrades.bonus('maxHp'), onEvent,
    openingDelay: (floor, index) => floor === 1 && index === 0 && !seen.has('b1-hit') ? 1.25 : 0,
    openingWindup: (floor, index) => floor === 1 && index < 2 && !seen.has('b1-block') ? 1.55 : 0,
  });
  const { state } = encounter;
  if (checkpoint) state.playerHp = Math.min(checkpoint.hp, state.maxPlayerHp);
  const subject = {
    get hp() { return state.playerHp; }, get maxHp() { return state.maxPlayerHp; },
    heal: amount => encounter.restore(amount),
  };

  // The old move/attack/guard flags only recorded input, even a missed swing.
  // Keep them for later floors, and save the B1 lessons on actual progress.
  function mark(key, lesson) {
    const size = seen.size;
    seen.add(key);
    if (lesson && player.floor === 1) seen.add(lesson);
    if (seen.size !== size) save({ seen: [...seen] });
  }

  // Snapshots are taken only at an entrance, never half-way through a fight.
  function snapshot() {
    best = Math.max(best, player.floor);
    save({ best, run: {
      v: 1, floor: player.floor, seed: state.seed, hp: state.playerHp, prevBest,
      seconds: stats.seconds, kills: stats.kills, dryKills,
      items: items.snapshot(), upgrades: upgrades.snapshot(), offers: stats.offers.map(o => o.id),
    } });
  }

  function grant(id) {
    if (!items.gain(id)) return false;
    if (id === 'herb') dryKills = 0;
    emit({ type: 'gain', id });
    return true;
  }

  function recover(amount) {
    const before = subject.hp;
    encounter.restore(amount);
    if (subject.hp > before) emit({ type: 'recover', healed: subject.hp - before });
  }

  function onEvent(event) {
    emit(event);
    if (event.type === 'block' || event.type === 'parry') mark('guard', 'b1-block');
    if (event.type !== 'strike') return;
    mark('attack', 'b1-hit');
    if (!event.killed) return;
    stats.kills++;
    dryKills++;
    if (event.enemy.type === 'elite' || event.enemy.type === 'boss') {
      grant('rage');
      recover(event.enemy.type === 'boss' ? 2 : 1);
    }
    // A full belt can bank the next guaranteed drop, but never two.
    const early = player.floor <= 3;
    if (dryKills >= (early ? 5 : 8) || random() < (early ? 0.11 : 0.06)) grant('herb');
    else if (random() < 0.075) grant('rage');
  }

  function use(id) {
    if (stats.dead || stats.offers.length || !items.use(id, subject)) return false;
    stats.started = true;
    mark('item');
    emit({ type: 'use', id });
    return true;
  }

  function pick(id) {
    if (!stats.offers.some(o => o.id === id)) return false;
    const upgrade = upgrades.pick(id);
    if (!upgrade) return false;
    game.setPace(upgrades.pace());
    if (id === 'maxHp') encounter.restore(upgrade.step);
    stats.offers = [];
    mark('pick');
    snapshot();
    emit({ type: 'picked', id });
    return true;
  }

  function stop() {
    stats.cruising = false;
    runUp = 0;
  }

  // A brisk upward flick carries the knight to the next fight. Any new command
  // takes priority. Slow down before targets so a sprint opener can be timed.
  function steer(input, dt, reduced = false) {
    const command = { ...input };
    if (input.attack || input.guard || input.roll || input.technique || input.axis) stats.cruising = false;
    if (input.cruise) stats.cruising = true;
    const gap = state.nextDistance;
    if (gap < 2.25 || stats.dead) stats.cruising = false;
    if (stats.cruising) {
      command.axis = 1;
      command.runAmount = 1;
    }
    if (!stats.started && (command.axis || command.attack || command.guard || command.roll || command.technique)) {
      stats.started = true;
    }
    if (command.axis > 0) {
      if (player.floor !== 1 || stats.cruising || player.u >= ENTRY + 1.25) mark('move', 'b1-move');
      if (player.floor === 1 && stats.kills === 1 && (stats.cruising || player.u > state.enemies[0].u + 1))
        mark('b1-next');
    }
    if (command.axis >= 0.98 && gap > 5 && !state.engaged) {
      runUp += dt;
      command.runAmount = Math.max(command.runAmount || 0, ramp((runUp - 0.25) / 0.35));
      const chestDistance = state.chestU == null ? Infinity : state.chestU - player.u;
      const slow = Math.min(ramp((gap - 5) / 7), ramp((Math.abs(chestDistance) - 2) / 7));
      const surge = 1.35 + 0.32 * ramp((runUp - 1) / 1.2);
      command.travelRate = 1 + (reduced ? 0.65 : surge) * ramp((runUp - 0.25) / 0.6) * slow;
    } else runUp = 0;
    return command;
  }


  function advance(dt) {
    if (stats.dead || stats.offers.length) return;
    const next = state.floor !== player.floor;
    if (stats.started) {
      stats.seconds += dt;
      items.tick(dt);
    }
    encounter.advance(player, dt);
    if (action.name === 'JumpCut') mark('jump');
    if (action.name === 'Deflect') mark('parry');
    if (action.name === 'RollBackward') mark('roll');
    if (action.name === 'Guard' || action.name === 'Deflect') mark('guard');
    if (next) {
      if (state.kind === 'blessing') recover(state.maxPlayerHp * 0.5);
      // A first taste at B2, then every three completed floors.
      if (player.floor === 2 || (player.floor - 1) % 3 === 0) {
        stats.offers = upgrades.draft();
        if (stats.offers.length) stop();
        else encounter.restore(1);
      }
      snapshot();
      emit({ type: 'floor', kind: state.kind });
    }
    if (state.chestU != null && !state.chestOpened && player.u >= state.chestU - 1.65) {
      state.chestOpened = true;
      const reward = player.floor === 1 ? 'rage' : random() < 0.55 ? 'herb' : 'rage';
      if (!grant(reward)) grant(reward === 'herb' ? 'rage' : 'herb');
      recover(state.kind === 'blessing' ? 2 : 1);
      emit({ type: 'chest' });
    }
  }

  function finish() {
    if (state.playerHp > 0 || stats.dead) return;
    stats.dead = true;
    stats.record = player.floor > prevBest;
    best = Math.max(best, player.floor);
    stop();
    save({ best, run: null });
    emit({ type: 'end', record: stats.record });
  }

  function restart({ clearProgress = false } = {}) {
    if (clearProgress) {
      best = 0;
      seen.clear();
    }
    stop();
    upgrades.reset();
    items.reset();
    dryKills = 0;
    prevBest = best;
    encounter.reset(player);
    player.u = ENTRY;
    game.setPace(upgrades.pace());
    game.setMotionSettings(settings);
    Object.assign(stats, { kills: 0, seconds: 0, started: false, offers: [], dead: false, record: false });
  }

  return {
    encounter, state, stats, items, upgrades, seen, use, pick, advance, steer, finish, restart, stop,
    get best() { return best; },
    slots: () => items.view(subject),
    strike: () => upgrades.resolveStrike(items.damageBonus(), action.name, state.playerHp / state.maxPlayerHp),
  };
}
