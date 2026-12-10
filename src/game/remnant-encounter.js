import { DUNGEON, MOVEMENT, PROGRESSION } from '../config.js';
import { COMBAT } from './balance.js';
import { combatMoves } from './combat-moves.js?v=reactions1';
import { pathFrame } from './path.js';

// The floor corridor runs to about 354, then the exit stair begins.
// Solos keep a gap; the clusters are there so one horizontal cut can meet several bodies.
const placements = [
  { u: 18, side: 0 },
  { u: 34.2, side: -0.55 },
  { u: 34.9, side: 0.55, delay: 0.55 },
  { u: 52, side: 0 },
  { u: 86, side: -0.4 },
  { u: 104, side: 0.45 },
  { u: 124, side: -0.6 },
  { u: 124.7, side: 0 },
  { u: 125.4, side: 0.6, delay: 0.4 },
  { u: 146, side: 0 },
  { u: 186, side: 0.35 },
  { u: 198, side: -0.35 },
  { u: 228, side: 0 },
  { u: 246, side: -0.5 },
  { u: 246.7, side: 0.5, delay: 0.35 },
  { u: 272, side: 0 },
  { u: 290, side: 0.4 },
  { u: 314, side: -0.58 },
  { u: 314.8, side: 0.58, delay: 0.45 },
  { u: 332, side: 0 },
  { u: 346, side: -0.3 },
];
export const remnantRoster = placements.length;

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
const strikeRange = 1.18;
const aggroRange = 5;
const health = COMBAT.remnantHp;
const playerHealth = COMBAT.playerHp;
const heights = [0.55, 0.90, 1.23, 1.52];
const hitRadius = 0.31;

function touchesBody(blade, previous, frame) {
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
      const rx = frame.x - x, ry = frame.y + h - y, rz = frame.z - z;
      const along = Math.max(0, Math.min(1, (rx * dx + ry * dy + rz * dz) / length));
      if ((rx - along * dx) ** 2 + (ry - along * dy) ** 2 + (rz - along * dz) ** 2 <= hitRadius ** 2) return true;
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
  const resetEnemy = (enemy, { u, side, delay = 0 }) => Object.assign(enemy, {
    u, side, hp: health, action: 'WalkForward', time: 0, active: false, awake: false,
    engaged: false, cooldown: delay, readyAfter: delay, lastBlade: undefined,
    hitPlayer: false, swing: (enemy.swing ?? -1) + 1,
  });
  // Max HP above the base comes from the run. This encounter does not keep a second copy.
  const bonusHp = () => Math.max(0, options.bonusHp?.() ?? 0);
  const maxHealth = () => playerHealth + bonusHp();
  const state = {
    floor: initialFloor, enemies: placements.map(p => resetEnemy({}, p)),
    playerHp: maxHealth(), maxPlayerHp: maxHealth(), engaged: false, status: '',
    presence: { total: placements.length, active: 0, sleeping: placements.length },
  };
  const enemyFrame = {}, playerFrame = {}, awakePlayer = {};
  let lastPlayer, strikeSerial, respawn = 0, statusTime = 0;
  const struck = new Set();
  const describe = text => { state.status = text; statusTime = 2; };

  function beginFloor(floor) {
    state.floor = floor;
    state.maxPlayerHp = maxHealth();
    state.playerHp = Math.min(state.playerHp, state.maxPlayerHp);
    state.engaged = false;
    state.status = '';
    statusTime = 0;
    state.enemies.forEach((enemy, i) => resetEnemy(enemy, placements[i]));
    struck.clear();
    strikeSerial = lastPlayer = undefined;
  }

  function restartRun(player) {
    options.onRestart?.();
    player.floor = PROGRESSION.firstFloor;
    state.playerHp = playerHealth;
    beginFloor(player.floor);
  }

  function restore(amount = 0) {
    state.maxPlayerHp = maxHealth();
    state.playerHp = amount > 0
      ? Math.min(state.maxPlayerHp, state.playerHp + amount)
      : Math.min(state.playerHp, state.maxPlayerHp);
  }

  function syncAwake(player) {
    const sameFloor = player.floor === state.floor;
    if (sameFloor) pathFrame(player.u, awakePlayer);
    let active = 0;
    for (const enemy of state.enemies) {
      if (!sameFloor || enemy.action === 'Gone') {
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
    state.presence = { total: state.enemies.length, active, sleeping: state.enemies.length - active };
  }

  function playerLimit(player) {
    syncAwake(player);
    let limit = Infinity;
    for (const enemy of state.enemies) {
      if (!enemy.awake || !enemy.hp || enemy.u < player.u) continue;
      const clearance = Math.sqrt(bodyGap ** 2 - enemy.side ** 2);
      limit = Math.min(limit, enemy.u - clearance);
    }
    return limit;
  }

  function finishReaction(enemy, dt) {
    enemy.time += dt;
    const falling = enemy.action === 'Death';
    if (enemy.time >= reactionDurations[enemy.action] + (falling ? 0.35 : 0)) {
      enemy.action = falling ? 'Gone' : 'WalkForward';
      enemy.time = 0;
      enemy.cooldown = 0.35;
    }
  }

  function advanceEnemy(enemy, player, dt) {
    enemy.active = false;
    if (enemy.action === 'Gone') return;
    if (!enemy.awake) {
      enemy.engaged = false;
      if (enemy.action === 'Hit' || enemy.action === 'Death') finishReaction(enemy, dt);
      return;
    }
    const gap = enemy.u - player.u;
    enemy.engaged = gap >= 0 && player.u >= arenaStart - 1.5 && gap < aggroRange && enemy.hp > 0;
    if (enemy.action === 'Hit' || enemy.action === 'Death') {
      finishReaction(enemy, dt);
      return;
    }
    if (enemy.action === 'Attack') {
      enemy.time = Math.min(enemy.time + dt, move.duration);
      enemy.active = enemy.time >= move.active[0] && enemy.time <= move.active[1];
      if (enemy.time >= move.duration) {
        enemy.action = 'WalkForward';
        enemy.time = 0;
        enemy.cooldown = 0.95 + enemy.readyAfter;
      }
      return;
    }
    const range = strikeRange + (enemy.side ? 0.10 : 0);
    if (enemy.engaged && player.u >= arenaStart && gap <= range + 0.01) {
      enemy.cooldown = Math.max(0, enemy.cooldown - dt);
      if (enemy.cooldown === 0) {
        enemy.action = 'Attack';
        enemy.time = 0;
        enemy.hitPlayer = false;
        enemy.lastBlade = undefined;
        enemy.swing++;
      }
    } else if (enemy.engaged && gap > range) {
      const distance = Math.min(settings.forwardGaitSpeed * dt, gap - range, enemy.u - (arenaStart + range));
      if (distance > 0) {
        enemy.u -= distance;
        enemy.time += distance / settings.forwardGaitSpeed;
      }
    }
  }

  function advance(player, dt) {
    if (player.floor !== state.floor && state.playerHp > 0) beginFloor(player.floor);
    if (statusTime > 0 && (statusTime -= dt) <= 0) state.status = '';
    if (state.playerHp <= 0) {
      respawn -= dt;
      if (respawn > 0) return false;
      restartRun(player);
      return true;
    }
    syncAwake(player);
    for (const enemy of state.enemies) advanceEnemy(enemy, player, dt);
    state.engaged = state.enemies.some(enemy => enemy.engaged);
    return false;
  }

  const snapshot = blade => blade?.map(({ x, y, z }) => ({ x, y, z }));
  function resolvePlayerHit(player, action, playerBlade, strike) {
    if (player.floor !== state.floor || state.playerHp <= 0) return false;
    if (action.serial !== strikeSerial) {
      strikeSerial = action.serial;
      struck.clear();
      lastPlayer = undefined;
    }
    let hit = false;
    for (let index = 0; index < state.enemies.length; index++) {
      const enemy = state.enemies[index];
      if (!enemy.hp || !enemy.awake || struck.has(index)) continue;
      const gap = enemy.u - player.u;
      if (gap < 3 && gap > -0.6 &&
          touchesBody(playerBlade, lastPlayer, remnantFrame(enemy, enemyFrame))) {
        struck.add(index);
        const blow = typeof strike === 'function' ? strike() : null;
        const damage = blow?.damage ?? COMBAT.playerDamage;
        enemy.hp -= damage;
        if (enemy.hp <= 1e-8) enemy.hp = 0;
        const killed = enemy.hp === 0;
        let healed = false;
        if (killed && blow?.lifesteal && blow.lifestealHeal > 0 && state.playerHp < state.maxPlayerHp) {
          state.playerHp = Math.min(state.maxPlayerHp, state.playerHp + blow.lifestealHeal);
          healed = true;
        }
        enemy.action = killed ? 'Death' : 'Hit';
        enemy.time = 0;
        enemy.active = false;
        enemy.swing++;
        describe([blow?.crit ? '暴擊' : '', killed ? '骷髏已擊倒' : '擊中骷髏', healed ? '嗜血恢復' : ''].filter(Boolean).join('，'));
        hit = true;
      }
    }
    lastPlayer = snapshot(playerBlade);
    return hit;
  }

  function resolveEnemyHit(player, action, enemyBlades, onImpact) {
    if (player.floor !== state.floor || state.playerHp <= 0) return;
    let outcome;
    for (const [index, enemy] of state.enemies.entries()) {
      if (!enemy.hp || !enemy.awake) continue;
      const gap = enemy.u - player.u;
      const blade = enemyBlades[index];
      if (enemy.active && !enemy.hitPlayer && gap < 3 &&
          touchesBody(blade, enemy.lastBlade, pathFrame(player.u, playerFrame))) {
        enemy.hitPlayer = true;
        onImpact?.(index);
        const blocked = action.name === 'Parry' && action.time >= 0.035 && action.time <= 0.24;
        if (blocked || action.name === 'Guard') {
          outcome = blocked ? 'Parry' : 'Block';
          describe(blocked ? '架開骷髏的來擊' : '擋下骷髏的來擊');
        } else {
          outcome = 'Hit';
          state.playerHp = Math.max(0, state.playerHp - COMBAT.remnantDamage);
          describe(state.playerHp ? '受到骷髏攻擊' : '被擊倒，回到地下 1 層');
          if (!state.playerHp) {
            respawn = 1.3;
            break;
          }
        }
      }
      enemy.lastBlade = snapshot(blade);
    }
    return outcome;
  }

  return { state, playerLimit, advance, resolvePlayerHit, resolveEnemyHit, restore, respawnU: MOVEMENT.start };
}
