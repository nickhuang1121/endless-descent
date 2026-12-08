import { ACTION } from '../action-config.js';
import { MOVEMENT, PROGRESSION } from '../config.js';
import { advanceFloor } from './floor.js';
import { movePlayer } from './movement.js';
import { rollProgress } from './roll.js';

const attackStages = {
  Attack: { duration: ACTION.attackSeconds, join: ACTION.comboJoinSeconds, next: 'Combo' },
  Combo: { duration: ACTION.comboSeconds, join: ACTION.finisherJoinSeconds, next: 'Finisher' },
  Finisher: { duration: ACTION.finisherSeconds },
};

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
    let stage = attackStages[action.name];
    const rolling = action.name === 'RollBackward';

    if (!stage && !rolling) {
      if (command.roll) enter('RollBackward');
      else if (guard && action.name !== 'Guard') enter('Guard');
      else if (!guard && command.attack) {
        enter('Attack');
        stage = attackStages.Attack;
      }
    } else if (stage?.next && command.attack &&
               action.time >= stage.join - ACTION.comboLeadSeconds &&
               action.time <= stage.join + ACTION.comboGraceSeconds) {
      comboBuffered = true;
    }

    let remaining = dt;
    if (stage || action.name === 'RollBackward') {
      // Carry elapsed time across buffered strikes and back into locomotion.
      player.speed = 0;
      if (stage?.next && comboBuffered) {
        const beforeJoin = Math.max(0, stage.join - action.time);
        if (remaining < beforeJoin) {
          action.time += remaining;
          return;
        }
        remaining -= beforeJoin;
        enter(stage.next);
        stage = attackStages[action.name];
      }

      const duration = stage?.duration ?? ACTION.rollSeconds;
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
