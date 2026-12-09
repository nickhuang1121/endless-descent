import { DUNGEON, MOVEMENT, PROGRESSION } from '../config.js';
import { combatMoves } from './combat-moves.js?v=cutflow2';
import { pathFrame } from './path.js';

const spawn = DUNGEON.STAIR_RUN + 5;
const arenaStart = DUNGEON.STAIR_RUN + 0.8;
const bodyGap = 0.78;
const strikeRange = 1.18;
const aggroRange = 5;
const health = 3;
const playerHealth = 4;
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

export function createRemnantEncounter(settings) {
  const move = combatMoves(settings).Attack;
  const state = { u: spawn, hp: health, playerHp: playerHealth, action: 'WalkForward',
    time: 0, walking: false, active: false, engaged: false, status: '' };
  const enemyFrame = {}, playerFrame = {};
  let cooldown = 0;
  let playerHit, enemyHit, previousSerial, lastPlayer, lastEnemy;
  let respawn = 0;

  function playerLimit(player) {
    return player.floor === PROGRESSION.firstFloor && state.hp > 0 ? state.u - bodyGap : Infinity;
  }

  function advance(player, dt) {
    state.active = state.walking = false;
    if (player.floor !== PROGRESSION.firstFloor || state.hp <= 0) return false;
    if (state.playerHp <= 0) {
      respawn -= dt;
      if (respawn > 0) return false;
      Object.assign(state, { u: spawn, hp: health, playerHp: playerHealth, action: 'WalkForward',
        time: 0, engaged: false, status: '' });
      cooldown = 0;
      previousSerial = lastPlayer = lastEnemy = undefined;
      return true;
    }
    const gap = state.u - player.u;
    state.engaged = player.u >= arenaStart - 1.5 && gap < aggroRange;
    cooldown = Math.max(0, cooldown - dt);
    if (state.action === 'Attack') {
      state.time = Math.min(state.time + dt, move.duration);
      state.active = state.time >= move.active[0] && state.time <= move.active[1];
      if (state.time >= move.duration) {
        state.action = 'WalkForward';
        state.time = 0;
        cooldown = 0.95;
      }
    } else if (player.u >= arenaStart && gap <= strikeRange + 0.01 && cooldown === 0) {
      state.action = 'Attack';
      state.time = 0;
      enemyHit = false;
      lastEnemy = undefined;
    } else if (state.engaged && gap > strikeRange) {
      const distance = Math.min(settings.forwardGaitSpeed * dt, gap - strikeRange, state.u - (arenaStart + strikeRange));
      if (distance > 0) {
        state.u -= distance;
        state.walking = true;
        state.time += distance / settings.forwardGaitSpeed;
      }
    }
    return false;
  }

  function resolve(player, action, playerBlade, enemyBlade) {
    if (player.floor !== PROGRESSION.firstFloor || state.hp <= 0 || state.playerHp <= 0) return false;
    if (action.serial !== previousSerial) {
      previousSerial = action.serial;
      playerHit = false;
      lastPlayer = undefined;
    }
    const gap = state.u - player.u;
    let struck = false;
    if (!playerHit && gap < 3 && touchesBody(playerBlade, lastPlayer, pathFrame(state.u, enemyFrame))) {
      playerHit = struck = true;
      state.hp--;
      state.status = state.hp ? '擊中骷髏' : '骷髏已擊倒';
    }
    let parried = false;
    if (state.hp && !enemyHit && gap < 3 && touchesBody(enemyBlade, lastEnemy, pathFrame(player.u, playerFrame))) {
      enemyHit = true;
      parried = action.name === 'Parry' && action.time >= 0.035 && action.time <= 0.24;
      if (parried || action.name === 'Guard') {
        state.status = parried ? '架開骷髏的來擊' : '擋下骷髏的來擊';
      } else {
        state.playerHp--;
        state.status = state.playerHp ? '受到骷髏攻擊' : '被擊倒，返回樓梯';
        if (!state.playerHp) respawn = 1.3;
      }
    }
    // The view reuses its vectors every frame, so retain the actual previous pose.
    lastPlayer = playerBlade?.map(v => ({ x: v.x, y: v.y, z: v.z }));
    lastEnemy = enemyBlade?.map(v => ({ x: v.x, y: v.y, z: v.z }));
    return parried ? 'parry' : struck ? 'hit' : false;
  }

  return { state, playerLimit, advance, resolve, respawnU: MOVEMENT.start };
}
