import { ACTION } from '../action-config.js?v=v3-walk';
import { MOVEMENT, PROGRESSION } from '../config.js';
import { advanceFloor } from './floor.js';
import { movePlayer } from './movement.js?v=v3-run';
import { rollProgress } from './roll.js?v=v3-library';
import { combatMoves, travelAt } from './combat-moves.js';

export function createGame() {
  const player = { u: MOVEMENT.start, speed: 0, floor: PROGRESSION.firstFloor, stride: 0 };
  const action = { name: 'Idle', time: 0, serial: 0, active: false };
  let settings = ACTION;
  let moves;
  let buffered;
  let recentRun = 0;
  let recentRoll = 0;

  function enter(name) {
    action.name = name;
    action.time = 0;
    action.serial++;
    buffered = undefined;
    syncPose();
  }

  function syncPose() {
    const move = moves?.[action.name];
    const back = move?.back && action.time > move.join;
    action.clip = back ? move.back : move?.clip;
    action.clipTime = back ? action.time - move.join : action.time + (move?.offset ?? 0);
    action.active = Boolean(move?.active && action.time >= move.active[0] && action.time <= move.active[1]);
  }

  function setMotionSettings(profile, { preserveAction = false } = {}) {
    const roll = action.name === 'RollBackward';
    const oldDuration = roll ? settings.rollSeconds : moves?.[action.name]?.duration;
    settings = { ...ACTION, ...profile };
    moves = combatMoves(settings);
    if (preserveAction) {
      const newDuration = roll ? settings.rollSeconds : moves[action.name]?.duration;
      if (oldDuration && newDuration) action.time *= newDuration / oldDuration;
      if (buffered && !moves[buffered]) buffered = undefined;
      if (oldDuration && !newDuration) enter('Idle');
      else syncPose();
      return;
    }
    recentRun = recentRoll = 0;
    enter('Idle');
    player.speed = 0;
  }

  function canChain(move) {
    return Boolean(move?.next && moves[move.next] &&
      action.time >= move.join - settings.comboLeadSeconds &&
      action.time <= move.join + settings.comboGraceSeconds);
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
      else if (command.guard && action.time >= move.guardAt) enter('Guard');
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

  function advanceAction(dt) {
    const move = moves?.[action.name];
    const roll = action.name === 'RollBackward';
    if (!move && !roll) return dt;
    player.speed = 0;
    const duration = roll ? settings.rollSeconds : move.duration;
    const until = buffered && !roll ? Math.max(action.time, move.join) : duration;
    const end = Math.min(action.time + dt, until);
    const used = end - action.time;
    if (roll) {
      const position = t => rollProgress(t, settings.rollCurve, duration);
      player.u = Math.max(MOVEMENT.min, player.u - settings.rollDistance * (position(end) - position(action.time)));
    } else if (move.travel) {
      player.u += travelAt(end, move.travel) - travelAt(action.time, move.travel);
      advanceFloor(player);
    }
    action.time = end;
    syncPose();
    if (end < until) return 0;
    if (roll && !buffered) recentRoll = 0.22;
    const next = buffered;
    enter(next ?? 'Idle');
    const remaining = Math.max(0, dt - used);
    return next ? advanceAction(remaining) : remaining;
  }

  function update(command, dt) {
    if (typeof command === 'number') command = { axis: command };
    const axis = command.axis || 0;
    const run = axis > 0 && settings.runGaitSpeed ? Math.min(1, Math.max(0, command.runAmount || 0)) : 0;
    if (axis < 0 || command.guard || (axis > 0 && run === 0)) recentRun = 0;
    else if (!moves?.[action.name] && action.name !== 'RollBackward' && run > 0) recentRun = 0.32;
    readIntent(command);
    const remaining = advanceAction(dt);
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
      movePlayer(player, axis, remaining, run);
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
    if (action.name === 'Deflect') return { label: move.label, time: action.time, duration: move.duration, cue: '輕點截擊' };
    const phase = action.active ? '揮劍' : action.time < move.active[0] ? '起手' : '收招';
    let cue = '';
    if (buffered) cue = '已接' + moves[buffered].label;
    else if (canChain(move)) {
      cue = '可接第 ' + move.number + ' 段' + (action.time >= move.guardAt ? '／回防' : '');
    }
    else if (action.time >= move.guardAt) cue = '可轉防禦';
    return { label: move.label, phase, time: action.time, duration: move.duration,
      joinStart: move.next ? move.join - settings.comboLeadSeconds : undefined,
      joinEnd: move.next ? Math.min(move.duration, move.join + settings.comboGraceSeconds) : undefined, cue };
  }

  return {
    player, action, update, setMotionSettings, combatStatus,
    confirmParry() {
      if (action.name === 'Parry' && moves.Deflect) enter('Deflect');
    },
    get nextStrike() {
      const move = moves?.[action.name];
      return !buffered && canChain(move) ? move.number : 0;
    },
  };
}
