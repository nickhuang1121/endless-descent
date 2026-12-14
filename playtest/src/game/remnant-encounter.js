import { DUNGEON, MOVEMENT, PROGRESSION } from '../config.js';
import { COMBAT, REMNANTS } from './balance.js';
import { floorPlan, MAX_ENEMIES } from './floors.js';
import { combatMoves } from './combat-moves.js';
import { pathFrame } from './path.js';

export const remnantRoster = MAX_ENEMIES;

// Path distance wakes the route ahead. World distance wakes the other branch of the
// crossing, where two different `u` values share one hallway. The sleep distances
// are wider so a skeleton on the boundary does not flicker.
export const REMNANT_ACTIVATION = {
  wakeAlong: 42,
  sleepAlong: 56,
  wakeWorld: 22,
  sleepWorld: 30,
};

export const REMNANT_REACTIONS = { Hit: 'RM/Hit_Bw', Death: 'RM/Death_Bw' };
const arenaStart = DUNGEON.STAIR_RUN + 0.8;
const bodyGap = 0.78;
const heights = [0.55, 0.90, 1.23, 1.52];
const hitRadius = 0.31;

function touchesBody(blade, previous, frame, scale = 1) {
  if (!blade) return false;
  const [base, tip] = blade;
  const [lastBase, lastTip] = previous ?? blade;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const steps = Math.max(1, Math.ceil(Math.max(distance(base, lastBase), distance(tip, lastTip)) / 0.10));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = lastBase.x + (base.x - lastBase.x) * t;
    const y = lastBase.y + (base.y - lastBase.y) * t;
    const z = lastBase.z + (base.z - lastBase.z) * t;
    const dx = lastTip.x + (tip.x - lastTip.x) * t - x;
    const dy = lastTip.y + (tip.y - lastTip.y) * t - y;
    const dz = lastTip.z + (tip.z - lastTip.z) * t - z;
    const length = dx * dx + dy * dy + dz * dz || 1;
    for (const h of heights) {
      const rx = frame.x - x, ry = frame.y + h * scale - y, rz = frame.z - z;
      const along = Math.max(0, Math.min(1, (rx * dx + ry * dy + rz * dz) / length));
      if ((rx - along * dx) ** 2 + (ry - along * dy) ** 2 + (rz - along * dz) ** 2 <= (hitRadius * scale) ** 2) return true;
    }
  }
  return false;
}

export function remnantFrame(enemy, out) {
  pathFrame(enemy.u, out);
  out.x += out.rx * enemy.side;
  out.z += out.rz * enemy.side;
  return out;
}

export function createRemnantEncounter(settings, reactionDurations, initialFloor = 1, options = {}) {
  const move = combatMoves(settings).Attack;
  const seed = () => Math.floor((options.random ?? Math.random)() * 0x100000000);
  const maxHealth = () => COMBAT.playerHp + Math.max(0, options.bonusHp?.() ?? 0);
  const pool = Array.from({ length: remnantRoster }, () => ({}));
  const state = {
    floor: initialFloor, seed: options.seed ?? seed(), enemies: [],
    playerHp: maxHealth(), maxPlayerHp: maxHealth(), engaged: false, status: '',
    presence: { total: 0, active: 0, sleeping: 0 },
  };
  const enemyFrame = {}, playerFrame = {}, awakePlayer = {};
  let lastPlayer, strikeSerial, statusTime, turnDelay, hurtDelay;
  const struck = new Set();
  const describe = text => { state.status = text; statusTime = 2; };
  const event = (type, enemy, extra) => options.onEvent?.({
    type, enemy, index: enemy.index, armored: enemy.armored, ...extra,
  });

  function beginFloor(floor) {
    const plan = floorPlan(floor, state.seed);
    Object.assign(state, {
      floor, kind: plan.kind, pressure: plan.pressure, chestU: plan.chestU,
      chestOpened: false, nextDistance: plan.enemies[0].u - MOVEMENT.start,
      maxPlayerHp: maxHealth(), engaged: false, status: '',
    });
    state.playerHp = Math.min(state.playerHp, state.maxPlayerHp);
    statusTime = turnDelay = hurtDelay = 0;
    state.enemies.length = 0;
    for (const [index, slot] of plan.enemies.entries()) {
      const enemy = pool[index];
      const spec = REMNANTS[slot.type];
      state.enemies.push(Object.assign(enemy, slot, {
        index, hp: spec.hp, maxHp: spec.hp, scale: spec.scale, armored: Boolean(spec.armored),
        action: 'WalkForward', time: 0, phase: 1, warning: 0, windup: 0, damage: 0,
        active: false, awake: false, engaged: false, cooldown: options.openingDelay?.(floor, index) ?? 0, lastBlade: null,
        hitPlayer: false, swing: (enemy.swing ?? -1) + 1, hitSerial: 0,
        swings: 0, braced: false, blocking: false, blocked: false, counter: false,
      }));
    }
    Object.assign(state.presence, { total: state.enemies.length, active: 0, sleeping: state.enemies.length });
    struck.clear();
    strikeSerial = lastPlayer = undefined;
  }
  beginFloor(initialFloor);

  function reset(player) {
    options.onRestart?.();
    Object.assign(player, { floor: PROGRESSION.firstFloor, u: MOVEMENT.start, stride: 0, speed: 0 });
    state.seed = seed();
    state.playerHp = maxHealth();
    beginFloor(player.floor);
  }

  function restore(amount = 0) {
    state.maxPlayerHp = maxHealth();
    if (state.playerHp > 0) state.playerHp = Math.min(state.maxPlayerHp, state.playerHp + Math.max(0, amount));
  }

  function syncAwake(player) {
    const sameFloor = player.floor === state.floor;
    if (sameFloor) pathFrame(player.u, awakePlayer);
    let active = 0;
    for (const enemy of state.enemies) {
      if (enemy.reserved && (state.chestOpened || player.u >= state.chestU + 2)) enemy.reserved = false;
      if (!sameFloor || enemy.action === 'Gone' || enemy.reserved) {
        enemy.awake = false;
      } else {
        const along = Math.abs(enemy.u - player.u);
        const frame = remnantFrame(enemy, enemyFrame);
        const world = Math.hypot(frame.x - awakePlayer.x, frame.y - awakePlayer.y, frame.z - awakePlayer.z);
        const near = along < REMNANT_ACTIVATION.wakeAlong || world < REMNANT_ACTIVATION.wakeWorld;
        const far = along > REMNANT_ACTIVATION.sleepAlong && world > REMNANT_ACTIVATION.sleepWorld;
        if (enemy.awake) {
          if (far) enemy.awake = false;
        } else if (near) enemy.awake = true;
      }
      if (enemy.awake) active++;
    }
    state.presence.active = active;
    state.presence.sleeping = state.enemies.length - active;
  }

  function playerLimit(player) {
    if (player.floor !== state.floor) return Infinity;
    let limit = Infinity;
    for (const enemy of state.enemies) {
      if (!enemy.hp || enemy.u < player.u) continue;
      // Full longitudinal clearance lets the lead step into the lane without
      // moving the player backwards or overlapping their model.
      limit = Math.min(limit, enemy.u - bodyGap * enemy.scale);
    }
    return limit;
  }

  function finishReaction(enemy, dt) {
    enemy.time += dt;
    const falling = enemy.action === 'Death';
    if (enemy.time >= reactionDurations[enemy.action] + (falling ? 0.35 : 0)) {
      enemy.action = falling ? 'Gone' : 'WalkForward';
      enemy.time = 0;
      enemy.cooldown = 0.24;
    }
  }

  function startAttack(enemy) {
    if (turnDelay > 0) return;
    const { type, phase, swings } = enemy;
    const fast = (type === 'elite' && swings % 2 === 1) ||
      (type === 'boss' && phase === 2 && swings % 3 !== 0);
    const windup = enemy.counter ? 0.51 : fast ? 0.53 : REMNANTS[type].windup;
    // Stretch the real tell and its collision window together on the first swing.
    const opening = swings === 0 ? options.openingWindup?.(state.floor, enemy.index) : 0;
    enemy.windup = Math.max(opening || 0, windup * (1 - 0.09 * state.pressure));
    enemy.damage = type === 'heavy' || (type === 'boss' && !fast) ? 2 : COMBAT.remnantDamage;
    enemy.action = 'Attack';
    enemy.warning = 0.001;
    enemy.time = 0;
    enemy.blocking = enemy.hitPlayer = enemy.counter = false;
    enemy.lastBlade = null;
    enemy.swing++;
    enemy.swings++;
    // Reserve the impact window, not the whole animation. The flanker can
    // begin a new tell during recovery, never on the same impact frame.
    turnDelay = enemy.windup + 0.26;
  }

  function advanceAttack(enemy, dt) {
    const [start, end] = move.active;
    const untilContact = Math.max(0, (start - enemy.time) * enemy.windup / start);
    const winding = Math.min(untilContact, dt);
    enemy.time += winding * start / enemy.windup + (dt - winding);
    enemy.warning = enemy.time < start ? enemy.time / start : 0;
    enemy.active = enemy.time >= start && enemy.time <= end;
    // Two quick strikes separated by a short reset, then a long opening.
    const followUp = (enemy.type === 'elite' && enemy.swings % 2 === 1) ||
      (enemy.type === 'boss' && enemy.phase === 2 && enemy.swings % 3 !== 0);
    if (enemy.time >= (followUp ? end + 0.18 : move.duration)) {
      enemy.action = 'WalkForward';
      enemy.time = 0;
      enemy.braced = false;
      enemy.cooldown = followUp ? 0 : REMNANTS[enemy.type].recovery * (1 - state.pressure * 0.36);
    }
  }

  function advanceEnemy(enemy, player, dt, lead) {
    enemy.active = false;
    enemy.engaged = false;
    if (enemy.action === 'Gone') return;
    const gap = enemy.u - player.u;
    const spec = REMNANTS[enemy.type];
    const chase = enemy.type === 'berserker' ? 11 : 7.5;
    enemy.engaged = enemy.awake && gap >= 0 && player.u >= arenaStart - 1.5 && gap < chase && enemy.hp > 0;
    if (enemy.action === 'Hit' || enemy.action === 'Death') {
      finishReaction(enemy, dt);
      return;
    }
    if (!enemy.awake) return;
    if (enemy.action === 'Attack') {
      advanceAttack(enemy, dt);
      return;
    }
    // Paired enemies retain a flank for wide cuts. The lead closes toward the
    // centre so that a vertical strike can always connect on the one-axis path.
    if (enemy.engaged && !lead && enemy.side) {
      enemy.side = Math.sign(enemy.side) * Math.max(0, Math.abs(enemy.side) - dt * 1.55);
    }
    const range = lead ? 1.42 : 1.13 * enemy.scale;
    if (!enemy.engaged || gap > range + 0.01 || player.u < arenaStart) {
      enemy.blocking = enemy.counter = false;
      enemy.action = 'WalkForward';
      if (enemy.engaged && gap > range) {
        const stop = Math.max(player.u + range, arenaStart + range, lead ? lead.u + 0.12 : 0);
        const distance = Math.min(settings.forwardGaitSpeed * spec.pace * dt * (1 + 0.18 * state.pressure), enemy.u - stop);
        if (distance > 0) {
          enemy.u -= distance;
          enemy.time += distance / settings.forwardGaitSpeed;
        }
      }
      return;
    }
    enemy.cooldown = Math.max(0, enemy.cooldown - dt);
    if (enemy.cooldown > 0) {
      // Settle into the idle pose in reach instead of freezing mid-stride.
      if (enemy.action === 'WalkForward') enemy.action = 'Idle';
      return;
    }
    if (enemy.type === 'guard' && !enemy.blocking && !enemy.counter) {
      enemy.blocking = true;
      enemy.action = 'Guard';
      enemy.time = 0;
      enemy.cooldown = 1.15;
    } else {
      startAttack(enemy);
    }
  }

  function nextDistance(player) {
    state.nextDistance = Infinity;
    state.engaged = false;
    for (const enemy of state.enemies) {
      if (enemy.hp && enemy.u >= player.u) state.nextDistance = Math.min(state.nextDistance, enemy.u - player.u);
      if (enemy.hp && enemy.engaged) state.engaged = true;
    }
  }

  function advance(player, dt) {
    if (state.playerHp <= 0) return;
    if (player.floor !== state.floor) beginFloor(player.floor);
    if (statusTime > 0 && (statusTime -= dt) <= 0) state.status = '';
    turnDelay = Math.max(0, turnDelay - dt);
    hurtDelay = Math.max(0, hurtDelay - dt);
    syncAwake(player);
    let lead;
    for (const enemy of state.enemies) {
      advanceEnemy(enemy, player, dt, lead);
      if (enemy.engaged) lead = enemy;
    }
    nextDistance(player);
  }

  function react(enemy, killed) {
    enemy.action = killed ? 'Death' : 'Hit';
    enemy.time = enemy.warning = 0;
    enemy.active = enemy.blocking = enemy.counter = false;
    enemy.swing++;
  }

  const snapshot = blade => blade?.map(({ x, y, z }) => ({ x, y, z }));
  function resolvePlayerHit(player, action, playerBlade, strike) {
    if (player.floor !== state.floor || state.playerHp <= 0) return false;
    if (action.serial !== strikeSerial) {
      strikeSerial = action.serial;
      struck.clear();
      lastPlayer = undefined;
    }
    if (!playerBlade) {
      lastPlayer = undefined;
      return false;
    }
    let hit = false;
    const power = { Riposte: 2.5, JumpCut: 1.5, Finisher: 1.35, RightFinish: 1.35, RollCut: 1.35 }[action.name] ?? 1;
    for (let index = 0; index < state.enemies.length; index++) {
      const enemy = state.enemies[index];
      if (!enemy.hp || !enemy.awake || struck.has(index)) continue;
      const gap = enemy.u - player.u;
      if (gap >= 3 || gap < 0 || !touchesBody(playerBlade, lastPlayer, remnantFrame(enemy, enemyFrame), enemy.scale)) continue;
      struck.add(index);
      const blow = strike?.();
      const blocked = enemy.blocking && power === 1;
      const damage = (blow?.damage ?? COMBAT.playerDamage) * power * (blocked ? 0.25 : 1);
      enemy.hp -= damage;
      if (enemy.hp <= 1e-8) enemy.hp = 0;
      const killed = enemy.hp === 0;
      const before = state.playerHp;
      if (killed && blow?.lifesteal) restore(blow.lifestealHeal);
      const healed = state.playerHp - before;
      enemy.hitSerial++;
      enemy.blocked = blocked;
      // After a stagger, a heavy foe braces for one exchange. A riposte
      // still drives them back and all hits still deal their full damage.
      const stagger = power > 1 && (!enemy.braced || action.name === 'Riposte');
      if (killed || stagger || !enemy.armored) {
        react(enemy, killed);
        enemy.braced = enemy.armored && enemy.type !== 'guard';
      } else if (blocked) {
        enemy.cooldown = 0;
        enemy.counter = true;
      }
      if (enemy.type === 'boss' && !killed && enemy.phase === 1 && enemy.hp <= enemy.maxHp / 2) {
        enemy.phase = 2;
        enemy.swings = 1;
        enemy.braced = true;
        react(enemy, false);
        event('phase', enemy);
      }
      describe([blow?.crit ? '暴擊' : '', killed ? '骷髏已擊倒' : '擊中骷髏', healed ? '嗜血恢復' : ''].filter(Boolean).join('，'));
      event('strike', enemy, { damage, killed, blocked, crit: Boolean(blow?.crit), healed });
      hit = true;
    }
    if (hit) nextDistance(player);
    lastPlayer = snapshot(playerBlade);
    return hit;
  }

  function resolveEnemyHit(player, action, enemyBlades, onImpact) {
    if (player.floor !== state.floor || state.playerHp <= 0) return;
    for (const [index, enemy] of state.enemies.entries()) {
      if (!enemy.hp || !enemy.awake || !enemy.active || enemy.hitPlayer) continue;
      const blade = enemyBlades[index];
      const gap = enemy.u - player.u;
      if (gap >= 0 && gap < 3 && touchesBody(blade, enemy.lastBlade, pathFrame(player.u, playerFrame))) {
        enemy.hitPlayer = true;
        if (action.name === 'RollBackward' && action.time >= 0.04 && action.time <= 0.41) {
          event('dodge', enemy);
          continue;
        }
        if (action.name === 'Parry' && action.time >= 0.035 && action.time <= 0.24) {
          onImpact?.(index);
          describe('架開骷髏的來擊');
          react(enemy, false);
          event('parry', enemy);
          return 'Parry';
        }
        if (action.name === 'Guard') {
          onImpact?.(index);
          describe('擋下骷髏的來擊');
          event('block', enemy);
          return 'Block';
        }
        if (hurtDelay > 0) continue;
        onImpact?.(index);
        const damage = enemy.damage || COMBAT.remnantDamage;
        state.playerHp = Math.max(0, state.playerHp - damage);
        hurtDelay = (settings.clipDurations?.['RM/Hit_Bw'] ?? 0.6) + 0.16;
        describe(state.playerHp ? '受到骷髏攻擊' : '被擊倒');
        event('hurt', enemy, { damage, killed: !state.playerHp });
        return 'Hit';
      }
      enemy.lastBlade = snapshot(blade);
    }
  }

  return { state, playerLimit, advance, resolvePlayerHit, resolveEnemyHit, restore, reset };
}
