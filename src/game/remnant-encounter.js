import { DUNGEON, MOVEMENT } from '../config.js';
import { combatMoves } from './combat-moves.js?v=reactions1';
import { pathFrame } from './path.js';

const placements = [
  { u: 17, side: 0 },
  { u: 33, side: -0.49 },
  { u: 33.5, side: 0.49, delay: 0.55 },
  { u: 49, side: 0 },
];
export const REMNANT_REACTIONS = { Hit: 'RM/Hit_Bw', Death: 'RM/Death_Bw' };
const arenaStart = DUNGEON.STAIR_RUN + 0.8;
const bodyGap = 0.78;
const strikeRange = 1.18;
const aggroRange = 5;
const health = 3;
const playerHealth = 6;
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

export function createRemnantEncounter(settings, reactionDurations, initialFloor = 1) {
  const move = combatMoves(settings).Attack;
  const resetEnemy = (enemy, { u, side, delay = 0 }) => Object.assign(enemy, {
    u, side, hp: health, action: 'WalkForward', time: 0, active: false,
    engaged: false, cooldown: delay, readyAfter: delay, lastBlade: undefined,
    hitPlayer: false, receivedSwing: undefined, swing: (enemy.swing ?? -1) + 1,
  });
  const state = { floor: initialFloor, enemies: placements.map(p => resetEnemy({}, p)),
    playerHp: playerHealth, maxPlayerHp: playerHealth, engaged: false, status: '' };
  const enemyFrame = {}, playerFrame = {};
  let lastPlayer, previousSerial, respawn = 0, statusTime = 0;
  const describe = text => { state.status = text; statusTime = 2; };

  function reset(floor) {
    Object.assign(state, { floor, playerHp: playerHealth, engaged: false, status: '' });
    state.enemies.forEach((enemy, i) => resetEnemy(enemy, placements[i]));
    previousSerial = lastPlayer = undefined;
  }

  function playerLimit(player) {
    let limit = Infinity;
    for (const enemy of state.enemies) {
      if (player.floor !== state.floor || !enemy.hp || enemy.u < player.u) continue;
      const clearance = Math.sqrt(bodyGap ** 2 - enemy.side ** 2);
      limit = Math.min(limit, enemy.u - clearance);
    }
    return limit;
  }

  function advanceEnemy(enemy, player, dt) {
    enemy.active = false;
    const gap = enemy.u - player.u;
    enemy.engaged = gap >= 0 && player.u >= arenaStart - 1.5 && gap < aggroRange && enemy.hp > 0;
    if (enemy.action === 'Gone') return;
    if (enemy.action === 'Hit' || enemy.action === 'Death') {
      enemy.time += dt;
      const falling = enemy.action === 'Death';
      // Hold the last pose long enough for the fall to read before removing it.
      if (enemy.time >= reactionDurations[enemy.action] + (falling ? 0.35 : 0)) {
        enemy.action = falling ? 'Gone' : 'WalkForward';
        enemy.time = 0;
        enemy.cooldown = 0.35;
      }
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
    if (player.floor !== state.floor) reset(player.floor);
    if (statusTime > 0 && (statusTime -= dt) <= 0) state.status = '';
    if (!state.playerHp) {
      respawn -= dt;
      if (respawn > 0) return false;
      reset(player.floor);
      return true;
    }
    for (const enemy of state.enemies) advanceEnemy(enemy, player, dt);
    state.engaged = state.enemies.some(enemy => enemy.engaged);
    return false;
  }

  const snapshot = blade => blade?.map(({ x, y, z }) => ({ x, y, z }));
  function resolvePlayerHit(player, action, playerBlade) {
    if (player.floor !== state.floor || !state.playerHp) return false;
    if (action.serial !== previousSerial) {
      previousSerial = action.serial;
      lastPlayer = undefined;
    }
    let struck = false;
    for (const enemy of state.enemies) {
      if (!enemy.hp) continue;
      const gap = enemy.u - player.u;
      if (gap < 3 && gap > -0.6 && enemy.receivedSwing !== action.serial &&
          touchesBody(playerBlade, lastPlayer, remnantFrame(enemy, enemyFrame))) {
        enemy.receivedSwing = action.serial;
        enemy.hp--;
        enemy.action = enemy.hp ? 'Hit' : 'Death';
        enemy.time = 0;
        enemy.active = false;
        enemy.swing++;
        describe(enemy.hp ? '擊中骷髏' : '骷髏已擊倒');
        struck = true;
      }
    }
    lastPlayer = snapshot(playerBlade);
    return struck;
  }

  function resolveEnemyHit(player, action, enemyBlades, onImpact) {
    if (player.floor !== state.floor || !state.playerHp) return;
    let outcome;
    for (const [index, enemy] of state.enemies.entries()) {
      if (!enemy.hp) continue;
      const gap = enemy.u - player.u;
      const blade = enemyBlades[index];
      if (enemy.active && !enemy.hitPlayer && gap < 3 &&
          touchesBody(blade, enemy.lastBlade, pathFrame(player.u, playerFrame))) {
        enemy.hitPlayer = true;
        onImpact?.(index);
        const blocked = action.name === 'Parry' && action.time >= 0.035 && action.time <= 0.24;
        if (blocked || action.name === 'Guard' || action.name === 'GuardHit') {
          outcome = blocked ? 'Parry' : 'GuardHit';
          describe(blocked ? '架開骷髏的來擊' : '擋下骷髏的來擊');
        } else {
          outcome = 'Hit';
          state.playerHp--;
          describe(state.playerHp ? '受到骷髏攻擊' : '被擊倒，返回樓梯');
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

  return { state, playerLimit, advance, resolvePlayerHit, resolveEnemyHit, respawnU: MOVEMENT.start };
}
