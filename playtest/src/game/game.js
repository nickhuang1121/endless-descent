import { ACTION } from '../action-config.js';
import { MOVEMENT, PROGRESSION } from '../config.js';
import { advanceFloor } from './floor.js';
import { movePlayer } from './movement.js';
import { rollProgress } from './roll.js';
import { combatMoves, travelAt } from './combat-moves.js';

export function createGame() {
  const player = { u: MOVEMENT.start, speed: 0, floor: PROGRESSION.firstFloor, stride: 0 };
  const action = { name: 'Idle', time: 0, serial: 0, active: false };
  let settings = ACTION;
  let moves;
  let buffered;
  let rollBuffer = 0;
  let recentRun = 0;
  let recentRoll = 0;
  let handling = { attackRate: 1, moveRate: 1 };
  let modifiers = { attack: 1, move: 1, roll: 1 };

  // Sword length and the floor boons are separate factors. Neither replaces the other.
  function pace(kind) {
    if (kind === 'attack') return handling.attackRate * modifiers.attack;
    if (kind === 'move') return handling.moveRate * modifiers.move;
    return modifiers.roll;
  }

  function enter(name, startTime = 0) {
    action.name = name;
    action.time = startTime;
    action.serial++;
    buffered = undefined;
    rollBuffer = 0;
    syncPose();
  }

  function syncPose() {
    const move = moves?.[action.name];
    const back = move?.back && action.time > move.join;
    action.clip = back ? move.back : move?.clip;
    action.clipTime = back ? action.time - move.join : action.time + (move?.offset ?? 0);
    action.active = Boolean(move?.active && action.time >= move.active[0] && action.time <= move.active[1]);
  }

  function setMotionSettings(profile) {
    settings = { ...ACTION, ...profile };
    moves = combatMoves(settings);
    recentRun = recentRoll = 0;
    enter('Idle');
    player.speed = 0;
  }

  function canChain(move) {
    return Boolean(move?.next && moves[move.next] &&
      action.time >= move.join - settings.comboLeadSeconds &&
      action.time <= move.join + settings.comboGraceSeconds);
  }

  function canCrossCut(move) {
    return Boolean(move?.opposite && moves[move.opposite] &&
      action.time > move.active[1] && action.time < move.duration);
  }

  function readIntent(command) {
    if (!moves) return;
    const move = moves[action.name];
    const technique = command.technique;
    const side = technique === 'left' ? 'LeftCut' : technique === 'right' ? 'RightCut' : undefined;
    if (action.name === 'RollBackward') {
      if (command.attack && moves.RollCut && action.time >= settings.rollSeconds * 0.65) buffered = 'RollCut';
      return;
    }
    if (move) {
      if (action.name === 'Deflect' && (command.attack || technique === 'parry')) enter('Riposte');
      else if (move.active && (command.roll || rollBuffer > 0) &&
        action.time >= (move.guardAt ?? move.active[1] + 0.1)) enter('RollBackward');
      else if (command.roll && move.active) rollBuffer = 0.15;
      else if (move.active && command.guard && action.time >= (move.guardAt ?? move.active[1] + 0.1)) enter('Guard');
      else if (!buffered && side === move.opposite && canCrossCut(move)) buffered = side;
      else if (!buffered && canChain(move)) {
        // The basic string can branch into a directional opener. Each side's
        // own follow-ups start in the pose where its preceding strike finishes.
        if (side && moves[side] && ['Attack', 'Combo'].includes(action.name)) buffered = side;
        else if (command.attack) buffered = move.next;
      }
      return;
    }
    if (command.roll) {
      recentRoll = recentRun = 0;
      enter('RollBackward');
    } else if (technique === 'parry' && moves.Parry) enter('Parry');
    else if (technique === 'jump' && moves.JumpCut) enter('JumpCut');
    else if (command.guard) {
      if (action.name !== 'Guard') enter('Guard');
    } else if (side && moves[side]) enter(side);
    else if (command.attack) {
      if (recentRoll > 0 && moves.RollCut) enter('RollCut');
      else if (recentRun > 0 && moves.DashCut) enter('DashCut');
      else enter('Attack');
    }
  }

  function advanceAction(dt, limit, guard) {
    const move = moves?.[action.name];
    const roll = action.name === 'RollBackward';
    if (!move && !roll) return dt;
    const rate = roll ? pace('roll') : move?.active ? pace('attack') : 1;
    player.speed = 0;
    const duration = roll ? settings.rollSeconds : move.duration;
    const leftToRight = action.name === 'LeftCut' && buffered === 'RightCut' && moves.RightCrossCut;
    const followWithReturn = leftToRight && action.time <= move.join + 2 / 30;
    // The authored return fits the left strike's finishing pose. Once that
    // pose has passed, let the sword come around before blending into Attack5.
    const join = leftToRight && !followWithReturn ? move.join + 9 / 30 : move?.join;
    const until = buffered && !roll ? Math.max(action.time, join) : duration;
    const end = Math.min(action.time + dt * rate, until);
    const used = (end - action.time) / rate;
    if (roll) {
      const position = t => rollProgress(t, settings.rollCurve, duration);
      player.u = Math.max(MOVEMENT.min, player.u - settings.rollDistance * (position(end) - position(action.time)));
    } else if (move.travel) {
      player.u += travelAt(end, move.travel) - travelAt(action.time, move.travel);
      player.u = Math.min(player.u, limit);
      advanceFloor(player);
    }
    action.time = end;
    syncPose();
    if (end < until) return 0;
    if (roll && !buffered) recentRoll = 0.22;
    const next = followWithReturn ? 'RightCrossCut' : buffered;
    // Compare the packed 30 Hz blade and hand trajectories: after nine
    // recovery frames, enter Attack5 at frame five and taper toward frame zero
    // as Attack9 returns to idle. The normal blend covers the remaining gap.
    const recovery = leftToRight ? end - move.join : 0;
    const startTime = leftToRight && !followWithReturn ?
      Math.max(0, (13 / 30 - recovery) / (4 / 30)) * (5 / 30) : 0;
    if (action.name === 'GuardHit' && guard) enter('Guard', settings.guardLoopStart ?? 0);
    else enter(next ?? 'Idle', startTime);
    const remaining = Math.max(0, dt - used);
    return next ? advanceAction(remaining, limit, guard) : remaining;
  }

  function update(command, dt, limit = Infinity) {
    if (typeof command === 'number') command = { axis: command };
    const axis = command.axis || 0;
    const run = axis > 0 && settings.runGaitSpeed ? Math.min(1, Math.max(0, command.runAmount || 0)) : 0;
    if (axis < 0 || command.guard || (axis > 0 && run === 0)) recentRun = 0;
    else if (!moves?.[action.name] && action.name !== 'RollBackward' && run > 0) recentRun = 0.32;
    readIntent(command);
    rollBuffer = Math.max(0, rollBuffer - dt);
    const remaining = advanceAction(dt, limit, command.guard);
    if (moves?.[action.name] || action.name === 'RollBackward') {
      recentRun = recentRoll = 0;
      return;
    }

    recentRun = Math.max(0, recentRun - remaining);
    recentRoll = Math.max(0, recentRoll - remaining);
    if (moves && command.guard) {
      if (action.name !== 'Guard') enter('Guard');
      player.speed = 0;
    } else {
      movePlayer(player, axis, remaining, run, pace('move') * (command.travelRate ?? 1));
      if (player.u > limit) {
        player.u = limit;
        player.speed = Math.min(0, player.speed);
      }
      advanceFloor(player);
      const threshold = axis === 0 ? settings.walkReleaseThreshold : settings.walkThreshold;
      const forward = run > 0 ? 'RunForward' : 'WalkForward';
      const next = player.speed > threshold ? forward :
        player.speed < -threshold && player.u > MOVEMENT.min ? 'WalkBackward' : 'Idle';
      if (next !== action.name) enter(next);
    }
    action.time += remaining;
    syncPose();
  }

  function combatStatus() {
    const move = moves?.[action.name];
    if (action.name === 'RollBackward') {
      return { label: '後翻滾', time: action.time, duration: settings.rollSeconds,
        joinStart: settings.rollSeconds * 0.65, joinEnd: settings.rollSeconds,
        cue: buffered ? '已接起身掃斬' : action.time >= settings.rollSeconds * 0.65 ? '輕點接起身掃斬' : '' };
    }
    if (!move) return { label: action.name === 'Guard' ? '防禦' : '',
      cue: recentRoll > 0 ? '輕點接起身掃斬' : '' };
    if (!move.active) return { label: move.label, time: action.time, duration: move.duration,
      cue: action.name === 'Deflect' ? '輕點截擊' : '' };
    const phase = action.active ? '揮劍' : action.time < move.active[0] ? '起手' : '收招';
    let cue = '';
    if (buffered) cue = '已接' + moves[buffered].label;
    else if (canCrossCut(move)) {
      cue = '可接' + moves[move.opposite].label;
      if (canChain(move)) cue += '／輕點續斬';
    } else if (canChain(move)) {
      cue = '可接第 ' + move.number + ' 段';
    }
    if (!buffered && action.time >= move.guardAt) cue += cue ? '／回防' : '可轉防禦';
    return { label: move.label, phase, time: action.time, duration: move.duration,
      joinStart: move.opposite && !move.next ? move.active[1] :
        move.opposite ? Math.min(move.active[1], move.join - settings.comboLeadSeconds) :
        move.next ? move.join - settings.comboLeadSeconds : undefined,
      joinEnd: move.opposite ? move.duration :
        move.next ? Math.min(move.duration, move.join + settings.comboGraceSeconds) : undefined, cue };
  }

  function striking(lag = 0) {
    const move = moves?.[action.name];
    if (!move?.active) return false;
    const time = action.time - lag;
    return time >= move.active[0] && time <= move.active[1];
  }

  return {
    player, action, update, setMotionSettings, combatStatus, striking,
    setSwordHandling(next) { handling = next; },
    setPace(next = {}) {
      modifiers = {
        attack: next.attack ?? 1,
        move: next.move ?? 1,
        roll: next.roll ?? 1,
      };
    },
    receiveImpact(outcome) {
      if (outcome === 'Parry') {
        if (action.name !== 'Parry' || !moves?.Deflect) return false;
        enter('Deflect');
      } else {
        if (!moves?.[outcome]) return false;
        enter(outcome);
      }
      recentRun = recentRoll = 0;
      player.speed = 0;
      return true;
    },
    confirmParry() {
      if (action.name === 'Parry' && moves.Deflect) enter('Deflect');
    },
    get nextStrike() {
      const move = moves?.[action.name];
      return !buffered && canChain(move) ? move.number : 0;
    },
  };
}
