import { ACTION, ROLL_CURVE } from '../action-config.js';
import { MOVEMENT, PROGRESSION } from '../config.js';
import { advanceFloor } from './floor.js';
import { movePlayer } from './movement.js';
import { rollProgress } from './roll.js?v=sword-v3';

function attackStages(settings) {
  return {
    Attack: { duration: settings.attackSeconds, join: settings.comboJoinSeconds, next: 'Combo' },
    Combo: { duration: settings.comboSeconds, join: settings.finisherJoinSeconds, next: 'Finisher' },
    Finisher: { duration: settings.finisherSeconds },
  };
}

export function createGame() {
  const player = { u: MOVEMENT.start, speed: 0, floor: PROGRESSION.firstFloor, stride: 0 };
  const action = { name: 'Idle', time: 0 };
  let settings = ACTION;
  let stages = attackStages(settings);
  let curve = ROLL_CURVE;
  let comboBuffered = false;

  function enter(name) {
    action.name = name;
    action.time = 0;
    comboBuffered = false;
  }

  function setMotionSettings(profile) {
    settings = { ...ACTION, ...profile };
    stages = attackStages(settings);
    curve = profile.rollCurve;
    enter('Idle');
    player.speed = 0;
  }

  function canChain(stage = stages[action.name]) {
    return Boolean(stage?.next &&
      action.time >= stage.join - settings.comboLeadSeconds &&
      action.time <= stage.join + settings.comboGraceSeconds);
  }

  function update(command, dt) {
    // Numeric input remains supported for callers that only simulate walking.
    const axis = typeof command === 'number' ? command : command.axis;
    const guard = command.guard;
    let stage = stages[action.name];
    const rolling = action.name === 'RollBackward';

    if (!stage && !rolling) {
      if (command.roll) enter('RollBackward');
      else if (guard && action.name !== 'Guard') enter('Guard');
      else if (!guard && command.attack) {
        enter('Attack');
        stage = stages.Attack;
      }
    } else if (command.attack && canChain(stage)) {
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
        stage = stages[action.name];
      }

      const duration = stage?.duration ?? settings.rollSeconds;
      const end = Math.min(action.time + remaining, duration);
      if (action.name === 'RollBackward') {
        const distance = settings.rollDistance *
          (rollProgress(end, curve, duration) - rollProgress(action.time, curve, duration));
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
      const next = player.speed > settings.walkThreshold ? 'WalkForward' :
        player.speed < -settings.walkThreshold && player.u > MOVEMENT.min ? 'WalkBackward' : 'Idle';
      if (next !== action.name) enter(next);
    }
    action.time += remaining;
  }

  return {
    player, action, update, setMotionSettings,
    get nextStrike() {
      if (!canChain() || comboBuffered) return 0;
      return action.name === 'Attack' ? 2 : 3;
    },
  };
}
