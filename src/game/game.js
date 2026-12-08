import { ACTION } from '../action-config.js';
import { MOVEMENT, PROGRESSION } from '../config.js';
import { advanceFloor } from './floor.js';
import { movePlayer } from './movement.js';
import { rollProgress } from './roll.js';

export function createGame() {
  const player = { u: MOVEMENT.start, speed: 0, floor: PROGRESSION.firstFloor, stride: 0 };
  const action = { name: 'Idle', time: 0 };
  let comboBuffered = false;

  function enter(name) {
    action.name = name;
    action.time = 0;
    comboBuffered = false;
  }

  function update(command, dt) {
    // Numeric input remains supported for callers that only simulate walking.
    const axis = typeof command === 'number' ? command : command.axis;
    const guard = command.guard;
    const timed = action.name === 'RollBackward' || action.name === 'Attack' || action.name === 'Combo';

    if (!timed) {
      if (command.roll) enter('RollBackward');
      else if (guard && action.name !== 'Guard') enter('Guard');
      else if (!guard && command.attack) enter('Attack');
    } else if (action.name === 'Attack' && command.attack &&
               action.time <= ACTION.comboJoinSeconds + ACTION.comboGraceSeconds) {
      comboBuffered = true;
    }

    let remaining = dt;
    if (action.name === 'Attack' || action.name === 'Combo' || action.name === 'RollBackward') {
      // These actions own movement until their sampled clip finishes. Carry
      // fractional frames over the combo splice and back into locomotion.
      player.speed = 0;
      if (action.name === 'Attack' && comboBuffered) {
        const beforeJoin = Math.max(0, ACTION.comboJoinSeconds - action.time);
        if (remaining < beforeJoin) {
          action.time += remaining;
          return;
        }
        remaining -= beforeJoin;
        enter('Combo');
      }

      const duration = action.name === 'Attack' ? ACTION.attackSeconds :
        action.name === 'Combo' ? ACTION.comboSeconds : ACTION.rollSeconds;
      const end = Math.min(action.time + remaining, duration);
      if (action.name === 'RollBackward') {
        const distance = ACTION.rollDistance * (rollProgress(end) - rollProgress(action.time));
        player.u = Math.max(MOVEMENT.min, player.u - distance);
      }
      remaining = Math.max(0, remaining - (end - action.time));
      action.time = end;
      if (end < duration) return;
      enter('Idle');
    }

    if (guard) {
      if (action.name !== 'Guard') enter('Guard');
      player.speed = 0;
    } else {
      movePlayer(player, axis, remaining);
      advanceFloor(player);
      const next = player.speed > ACTION.walkThreshold ? 'WalkForward' :
        player.speed < -ACTION.walkThreshold && player.u > MOVEMENT.min ? 'WalkBackward' : 'Idle';
      if (next !== action.name) enter(next);
    }
    action.time += remaining;
  }

  return { player, action, update };
}
